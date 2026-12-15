-- =====================================================================
-- 20. Импорт ба гар оруулга (1.5-р давталт)
-- Хүснэгтүүд (import_batches, import_rows) 20261214000700-д бий. Энд: нэмэлт багана, эрх, RPC.
--
-- Урсгал (free plan-д ачаалал бага):
--   1. Хөтөч файлыг өөрөө задална (Vercel функц, Storage ашиглахгүй), багана тааруулж мөр бүрийг хэвшүүлнэ.
--   2. import_create_batch → import_stage_rows (≤ 5000 мөрөөр хэсэгчлэн) → import_validate.
--   3. Урьдчилан харах: import_rows-оос 50 мөрөөр хуудаслана (RLS: imports.manage).
--   4. import_commit-ийг хэсэг хэсгээр дуудна (authenticated-ийн statement_timeout 8 сек тул нэг дуудалтад
--      бүгдийг биш). Хэсэг бүр өөрийн транзакцтай; тасарвал дахин дуудахад үргэлжилнэ.
--   5. import_rollback: 7 хоногийн дотор. Санхүүгийн мөрийг устгахгүй — борлуулалтыг хүчингүй болгож,
--      үлдэгдлийг эсрэг хөдөлгөөнөөр буцаана.
-- Мөрийн алдаа: [{"field":"price","code":"bad_money","value":"12.500₮"}] — UI нь imports.err.<code>-оор орчуулна.
-- Өргөтгөх migration: хуучин багана, функц устгахгүй.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 20.1 Нэмэлт багана, индекс
-- ---------------------------------------------------------------------
alter table public.import_batches
  add column if not exists file_name        text check (file_name is null or length(file_name) <= 200),
  add column if not exists unchanged_rows   int not null default 0,
  add column if not exists committed_rows   int not null default 0,
  add column if not exists checked_upto     int not null default 0;

alter table public.import_rows
  add column if not exists committed_at timestamptz,
  add column if not exists reverted_at  timestamptz;

create index if not exists import_batches_org_created_idx on public.import_batches (organization_id, created_at desc);
create index if not exists import_rows_pending_idx on public.import_rows (batch_id, row_no)
  where committed_at is null and status in ('new', 'update');
create index if not exists sales_import_batch_idx on public.sales (import_batch_id) where import_batch_id is not null;
create index if not exists stock_movements_source_idx on public.stock_movements (source_type, source_id);

-- ---------------------------------------------------------------------
-- 20.2 Эрх: импортын багц, мөрийг зөвхөн imports.manage эрхтэй хүн уншина
-- (борлуулалтын импортын мөрөнд бүх салбарын дүн байдаг — нэг салбарын худалдагч харах ёсгүй).
-- Бичих нь зөвхөн RPC.
-- ---------------------------------------------------------------------
drop policy if exists import_batches_read on public.import_batches;
create policy import_batches_read on public.import_batches for select to authenticated
  using (organization_id = any ((select app.org_ids())::uuid[]) and app.has_permission(organization_id, 'imports.manage'));
drop policy if exists import_rows_read on public.import_rows;
create policy import_rows_read on public.import_rows for select to authenticated
  using (organization_id = any ((select app.org_ids())::uuid[]) and app.has_permission(organization_id, 'imports.manage'));
revoke insert, update, delete on public.import_batches from authenticated;

-- ---------------------------------------------------------------------
-- 20.3 Аудит: бөөн импортын үед мөр бүрийг audit_log-д бичихгүй (50 мянган мөр = 200 мянган аудит мөр,
-- free plan-ийн 500 МБ-д их). Оронд нь багц бүрт нэг аудит мөр (import.commit / import.rollback).
-- app.bulk_import-ийг зөвхөн доорх security definer функцууд транзакцын дотор асаана.
-- ---------------------------------------------------------------------
create or replace function app.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_before jsonb; v_after jsonb;
  v_row jsonb;
  v_headers jsonb;
begin
  if current_setting('app.bulk_import', true) = 'on' then
    return coalesce(new, old);
  end if;
  v_old := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_row := coalesce(v_new, v_old);
  v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, v_new -> o.key)
      into v_before, v_after
      from jsonb_each(v_old) o
     where o.value is distinct from v_new -> o.key and o.key not in ('updated_at','search_text');
    if v_before is null then return new; end if;     -- өөрчлөлтгүй
  else
    v_before := v_old; v_after := v_new;
  end if;

  insert into public.audit_log (organization_id, branch_id, actor_user_id, support_session_id,
                                action, entity_type, entity_id, before, after, ip, user_agent)
  values (
    case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
         else (v_row ->> 'organization_id')::uuid end,
    (v_row ->> 'branch_id')::uuid,
    (select auth.uid()),
    nullif(current_setting('app.support_session_id', true), '')::uuid,
    tg_op, tg_table_name, v_row ->> 'id', v_before, v_after,
    nullif(split_part(v_headers ->> 'x-forwarded-for', ',', 1), '')::inet,
    v_headers ->> 'user-agent');
  return coalesce(new, old);
end $$;

create or replace function app.audit_event(p_org uuid, p_branch uuid, p_action text, p_entity text, p_id text, p_after jsonb)
returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (organization_id, branch_id, actor_user_id, action, entity_type, entity_id, after)
  values (p_org, p_branch, (select auth.uid()), p_action, p_entity, p_id, p_after);
$$;
revoke all on function app.audit_event(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 20.4 Туслах
-- ---------------------------------------------------------------------
create or replace function app.import_err(p_field text, p_code text) returns jsonb
language sql immutable parallel safe set search_path = '' as $$
  select jsonb_build_array(jsonb_build_object('field', p_field, 'code', p_code));
$$;

-- Барааг SKU-гаар (индекс: organization_id, sku; SKU үргэлж том үсгээр хадгалагдана), SKU байхгүй бол бар кодоор олно.
create or replace function app.import_variant(p_org uuid, p_sku text, p_barcode text) returns uuid
language sql stable set search_path = '' as $$
  select case
    when p_sku is not null then
      (select v.id from public.product_variants v where v.organization_id = p_org and v.sku = upper(p_sku))
    when p_barcode is not null then
      (select bc.variant_id from public.barcodes bc where bc.organization_id = p_org and bc.barcode = p_barcode)
  end;
$$;
revoke all on function app.import_variant(uuid, text, text) from public, anon, authenticated;

-- Байгууллагын «Файл импорт» эх сурвалж: импортын борлуулалтын давхардлыг (integration_source_id, external_id)
-- unique индексээр хамгаална. Нэг байгууллагад нэг.
create or replace function app.file_source(p_org uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('file_source:' || p_org::text, 0));
  select s.id into v_id from public.integration_sources s
   where s.organization_id = p_org and s.kind = 'file' and s.branch_id is null
   order by s.created_at limit 1;
  if v_id is null then
    insert into public.integration_sources (organization_id, kind, name)
    values (p_org, 'file', 'Файл импорт') returning id into v_id;
  end if;
  return v_id;
end $$;
revoke all on function app.file_source(uuid) from public, anon, authenticated;

-- Багц + эрх шалгах. Мөрийг түгжинэ (нэг багцыг зэрэг хоёр хүн батлахгүй).
create or replace function app.import_batch_for(p_batch uuid, p_lock boolean default true)
returns public.import_batches
language plpgsql security definer set search_path = '' as $$
declare b public.import_batches;
begin
  if (select auth.uid()) is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  if p_lock then
    select * into b from public.import_batches where id = p_batch for update;
  else
    select * into b from public.import_batches where id = p_batch;
  end if;
  if b.id is null or not app.has_permission(b.organization_id, 'imports.manage') then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  return b;
end $$;
revoke all on function app.import_batch_for(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 20.5 Багц үүсгэх. p = {entity, file_name, file_sha256, mapping, total_rows}
-- Ижил файл (sha256) аль хэдийн импортлогдсон бол багц үүсгэхгүй, өмнөхийг буцаана.
-- Хуучин мөрийг цэвэрлэнэ (DB-ийн хэмжээ бага байлгах): батлагдаагүй 2 хоногоос, батлагдсан 14 хоногоос
-- хуучин багцын import_rows-ийг устгана (багцын хураангуй үлдэнэ).
-- ---------------------------------------------------------------------
create or replace function public.import_create_batch(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_entity public.import_entity;
  v_sha    text := lower(nullif(btrim(coalesce(p ->> 'file_sha256', '')), ''));
  v_total  int;
  v_prev   public.import_batches;
  v_id     uuid;
begin
  if v_uid is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  if not app.has_permission(p_org, 'imports.manage') then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  v_entity := (p ->> 'entity')::public.import_entity;
  if v_entity not in ('products', 'stock', 'sales') then
    raise exception 'Төрөл буруу' using errcode = '22023', hint = 'import.bad_entity';
  end if;
  v_total := (p ->> 'total_rows')::int;
  if v_total is null or v_total not between 1 and 100000 then
    raise exception 'Мөрийн тоо буруу' using errcode = '22023', hint = 'import.too_many_rows';
  end if;
  if v_sha is null or v_sha !~ '^[0-9a-f]{64}$' then
    raise exception 'Файлын хэш буруу' using errcode = '22023', hint = 'import.bad_file';
  end if;
  if octet_length(coalesce(p -> 'mapping', '{}')::text) > 8000 then
    raise exception 'Тааруулга хэт урт' using errcode = '22023', hint = 'import.bad_file';
  end if;

  select * into v_prev from public.import_batches b
   where b.organization_id = p_org and b.file_sha256 = v_sha and b.status in ('committing', 'committed')
   order by b.created_at desc limit 1;
  if v_prev.id is not null then
    return jsonb_build_object('duplicate_of', jsonb_build_object(
      'id', v_prev.id, 'committed_at', coalesce(v_prev.committed_at, v_prev.created_at), 'entity', v_prev.entity));
  end if;

  -- Цэвэрлэгээ (энэ байгууллагынх л)
  delete from public.import_rows r using public.import_batches b
   where r.batch_id = b.id and b.organization_id = p_org
     and ((b.status in ('uploaded', 'parsing', 'validated', 'failed') and b.created_at < now() - interval '2 days')
       or (b.status in ('committed', 'rolled_back') and coalesce(b.committed_at, b.created_at) < now() - interval '14 days'));
  update public.import_batches b set status = 'failed'
   where b.organization_id = p_org and b.status in ('uploaded', 'parsing', 'validated')
     and b.created_at < now() - interval '2 days';

  insert into public.import_batches (organization_id, source_id, entity, file_name, file_sha256, mapping, status,
                                     total_rows, created_by)
  values (p_org, app.file_source(p_org), v_entity, left(btrim(coalesce(p ->> 'file_name', '')), 200), v_sha,
          coalesce(p -> 'mapping', '{}'), 'parsing', v_total, v_uid)
  returning id into v_id;
  return jsonb_build_object('id', v_id);
exception when invalid_text_representation then
  raise exception 'Утга буруу' using errcode = '22023', hint = 'import.bad_entity';
end $$;
revoke all on function public.import_create_batch(uuid, jsonb) from public, anon;
grant execute on function public.import_create_batch(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 20.6 Мөр хуулах. p_rows = [{row_no, raw:{…}, normalized:{…}, errors:[…]|null}], ≤ 5000.
-- Дахин илгээвэл (сүлжээ тасарч дахин оролдох) давхардахгүй.
-- ---------------------------------------------------------------------
create or replace function public.import_stage_rows(p_batch uuid, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  b     public.import_batches;
  v_n   int;
begin
  b := app.import_batch_for(p_batch, false);
  if b.status <> 'parsing' then
    raise exception 'Багц хуулах төлөвт биш' using errcode = '22023', hint = 'import.bad_state';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then
    raise exception 'Мөр 1–5000' using errcode = '22023', hint = 'import.bad_rows';
  end if;
  if octet_length(p_rows::text) > 4000000 then
    raise exception 'Хэсэг хэт том' using errcode = '22023', hint = 'import.bad_rows';
  end if;

  insert into public.import_rows (organization_id, batch_id, row_no, raw, normalized, status, errors)
  select b.organization_id, b.id, (x ->> 'row_no')::int,
         case when jsonb_typeof(x -> 'raw') = 'object' then x -> 'raw' else '{}'::jsonb end,
         case when jsonb_typeof(x -> 'normalized') = 'object' then x -> 'normalized' else '{}'::jsonb end,
         case when jsonb_typeof(x -> 'errors') = 'array' and jsonb_array_length(x -> 'errors') > 0
              then 'error'::public.import_row_status end,
         case when jsonb_typeof(x -> 'errors') = 'array' and jsonb_array_length(x -> 'errors') > 0
              then x -> 'errors' end
    from jsonb_array_elements(p_rows) x
   where (x ->> 'row_no')::int between 1 and b.total_rows + 1
  on conflict (batch_id, row_no) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
exception when invalid_text_representation then
  raise exception 'Мөр буруу' using errcode = '22023', hint = 'import.bad_rows';
end $$;
revoke all on function public.import_stage_rows(uuid, jsonb) from public, anon;
grant execute on function public.import_stage_rows(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 20.7 Шалгах: серверт дахин шалгаж (клиентэд итгэхгүй), DB-тэй тулгаж шинэ/шинэчлэх/өөрчлөлтгүй/алдаатай
-- гэж ангилна. Багцаар (set-based) — 50 мянган мөр хэдхэн секундэд.
-- normalized-д сервер нэмнэ: variant_id, product_id, branch_id, unit_id, current {…} (урьдчилан харахад хуучин утга).
-- ---------------------------------------------------------------------
create or replace function app.import_validate_products(b public.import_batches, p_lo int, p_hi int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_can_price boolean := app.has_permission(b.organization_id, 'price.update');
  v_def_unit  uuid;
begin
  select u.id into v_def_unit from public.units u
   where u.organization_id = b.organization_id order by (u.code = 'ш') desc, u.code limit 1;

  -- 1. Хэлбэр (клиент шалгасан ч дахин)
  update public.import_rows r set status = 'error', errors = e.errs
    from (select x.id,
            case when x.normalized ->> 'name' is not null and length(btrim(x.normalized ->> 'name')) > 200
                 then app.import_err('name', 'too_long') else '[]'::jsonb end
         || case when x.normalized ->> 'sku' is not null and x.normalized ->> 'sku' !~ '^[A-Z0-9][A-Z0-9._\-/]{0,39}$'
                 then app.import_err('sku', 'bad_sku') else '[]'::jsonb end
         || case when x.normalized ->> 'barcode' is not null and x.normalized ->> 'barcode' !~ '^[0-9A-Za-z\-]{4,32}$'
                 then app.import_err('barcode', 'bad_barcode') else '[]'::jsonb end
         || case when x.normalized ->> 'price' is not null and x.normalized ->> 'price' !~ '^\d{1,12}(\.\d{1,2})?$'
                 then app.import_err('price', 'bad_money') else '[]'::jsonb end
         || case when x.normalized ->> 'vat' is not null and x.normalized ->> 'vat' not in ('standard', 'zero', 'exempt')
                 then app.import_err('vat', 'bad_vat') else '[]'::jsonb end
         || case when x.normalized ->> 'sku' is null and x.normalized ->> 'barcode' is null
                      and length(btrim(coalesce(x.normalized ->> 'name', ''))) = 0
                 then app.import_err('name', 'required') else '[]'::jsonb end
         || case when length(coalesce(x.normalized ->> 'category', '')) > 60
                 then app.import_err('category', 'too_long') else '[]'::jsonb end
         || case when length(coalesce(x.normalized ->> 'brand', '')) > 60
                 then app.import_err('brand', 'too_long') else '[]'::jsonb end as errs
            from public.import_rows x where x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi) e
   where r.id = e.id and e.errs <> '[]'::jsonb;

  -- 2. Нэгж, ангилал, брэнд, одоо байгаа хувилбар (SKU эсвэл бар кодоор).
  -- Лавлах хүснэгтүүдийг нэг удаа уншиж hash join хийнэ (мөр бүрт дэд асуулга ажиллуулахгүй).
  with src as (
    select x.id, lower(x.normalized ->> 'unit') as unit_k, lower(x.normalized ->> 'category') as cat_k,
           lower(x.normalized ->> 'brand') as brand_k, upper(x.normalized ->> 'sku') as sku,
           x.normalized ->> 'barcode' as barcode, x.normalized ? 'unit' as has_unit
      from public.import_rows x where x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi
  ), un as (
    select distinct on (k) k, id from (
      select lower(u.code) as k, u.id, 0 as pri from public.units u where u.organization_id = b.organization_id
      union all
      select lower(u.name), u.id, 1 from public.units u where u.organization_id = b.organization_id) t
    order by k, pri
  ), ca as (
    select distinct on (lower(c.name)) lower(c.name) as k, c.id from public.categories c
     where c.organization_id = b.organization_id and c.archived_at is null
     order by lower(c.name), c.parent_id nulls first, c.id
  ), br as (
    select distinct on (lower(x.name)) lower(x.name) as k, x.id from public.brands x
     where x.organization_id = b.organization_id
     order by lower(x.name), x.archived_at nulls first, x.id
  )
  update public.import_rows r set normalized = r.normalized || jsonb_strip_nulls(jsonb_build_object(
           'unit_id', coalesce(un.id, case when not src.has_unit then v_def_unit end),
           'category_id', ca.id, 'brand_id', br.id,
           'variant_id', coalesce(vs.id, vb.id), 'product_id', coalesce(vs.product_id, vb.product_id)))
    from src
    left join un on un.k = src.unit_k
    left join ca on ca.k = src.cat_k
    left join br on br.k = src.brand_k
    left join public.product_variants vs on vs.organization_id = b.organization_id and vs.sku = src.sku
    left join public.barcodes bc on src.sku is null and bc.organization_id = b.organization_id and bc.barcode = src.barcode
    left join public.product_variants vb on vb.id = bc.variant_id
   where r.id = src.id;

  -- 3. Алдаа: нэгж олдсонгүй, бар код өөр бараанд, шинэ барааны нэр
  update public.import_rows r set status = 'error', errors = coalesce(r.errors, '[]'::jsonb) || e.errs
    from (select x.id,
            case when x.normalized ->> 'unit_id' is null then app.import_err('unit', 'unknown_unit') else '[]'::jsonb end
         || case when x.normalized ->> 'barcode' is not null and exists (
                      select 1 from public.barcodes bc
                       where bc.organization_id = b.organization_id and bc.barcode = x.normalized ->> 'barcode'
                         and bc.variant_id is distinct from (x.normalized ->> 'variant_id')::uuid)
                 then app.import_err('barcode', 'barcode_taken') else '[]'::jsonb end
         || case when x.normalized ->> 'variant_id' is null and length(btrim(coalesce(x.normalized ->> 'name', ''))) = 0
                 then app.import_err('name', 'required') else '[]'::jsonb end as errs
            from public.import_rows x where x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi) e
   where r.id = e.id and e.errs <> '[]'::jsonb;

  -- 4. Шинэ бараа
  update public.import_rows r set status = case
           when not v_can_price and r.normalized ->> 'price' is not null then 'error'::public.import_row_status
           else 'new'::public.import_row_status end,
         errors = case when not v_can_price and r.normalized ->> 'price' is not null
                       then app.import_err('price', 'price_forbidden') end
   where r.batch_id = b.id and r.status is null and r.row_no between p_lo and p_hi and r.normalized ->> 'variant_id' is null;

  -- 5. Байгаа бараа: хуучин утгыг хадгалж, өөрчлөгдөх эсэхийг тогтооно
  update public.import_rows r set
         normalized = r.normalized || jsonb_build_object('current', jsonb_build_object(
           'name', p.name, 'sku', v.sku, 'category', c.name, 'brand', br.name, 'unit', u.code, 'vat', p.vat_type,
           'price', op.price, 'barcode_present', (r.normalized ->> 'barcode') is null or bc.variant_id is not null)),
         status = case
           when not v_can_price and r.normalized ->> 'price' is not null
                and op.price is distinct from (r.normalized ->> 'price')::numeric then 'error'::public.import_row_status
           when (r.normalized ->> 'name' is not null and btrim(r.normalized ->> 'name') <> p.name)
             or (r.normalized ->> 'category' is not null and (r.normalized ->> 'category_id')::uuid is distinct from p.category_id)
             or (r.normalized ->> 'brand' is not null and (r.normalized ->> 'brand_id')::uuid is distinct from p.brand_id)
             or (r.normalized ->> 'unit' is not null and (r.normalized ->> 'unit_id')::uuid <> p.base_unit_id)
             or (r.normalized ->> 'vat' is not null and r.normalized ->> 'vat' <> p.vat_type::text)
             or (r.normalized ->> 'price' is not null and op.price is distinct from (r.normalized ->> 'price')::numeric)
             or (r.normalized ->> 'barcode' is not null and bc.variant_id is null)
             then 'update'::public.import_row_status
           else 'unchanged'::public.import_row_status end,
         errors = case when not v_can_price and r.normalized ->> 'price' is not null
                            and op.price is distinct from (r.normalized ->> 'price')::numeric
                       then app.import_err('price', 'price_forbidden') end
    from public.import_rows x
    join public.product_variants v on v.id = (x.normalized ->> 'variant_id')::uuid
    join public.products p on p.id = v.product_id
    left join public.categories c on c.id = p.category_id
    left join public.brands br on br.id = p.brand_id
    left join public.units u on u.id = p.base_unit_id
    left join lateral (select vp.price from public.variant_prices vp
                        where vp.variant_id = v.id and vp.branch_id is null and upper_inf(vp.valid)
                        order by lower(vp.valid) desc limit 1) op on true
    left join lateral (select bc0.variant_id from public.barcodes bc0
                        where bc0.organization_id = v.organization_id and bc0.variant_id = v.id
                          and bc0.barcode = x.normalized ->> 'barcode') bc on true
   where r.id = x.id and x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi;
end $$;
revoke all on function app.import_validate_products(public.import_batches, int, int) from public, anon, authenticated;

-- Файл доторх давхардал (бүх мөрийг харж): ижил SKU, бар код, эсвэл ижил бараа хоёр удаа.
create or replace function app.import_validate_products_final(b public.import_batches) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.import_rows r set status = 'error', errors = e.errs
    from (select x.id,
            case when x.normalized ->> 'sku' is not null
                      and row_number() over (partition by upper(x.normalized ->> 'sku') order by x.row_no) > 1
                 then app.import_err('sku', 'dup_in_file') else '[]'::jsonb end
         || case when x.normalized ->> 'barcode' is not null
                      and row_number() over (partition by x.normalized ->> 'barcode' order by x.row_no) > 1
                 then app.import_err('barcode', 'dup_in_file') else '[]'::jsonb end
         || case when x.normalized ->> 'variant_id' is not null
                      and row_number() over (partition by x.normalized ->> 'variant_id' order by x.row_no) > 1
                      and (x.normalized ->> 'sku' is null
                           or row_number() over (partition by upper(x.normalized ->> 'sku') order by x.row_no) = 1)
                 then app.import_err('sku', 'dup_in_file') else '[]'::jsonb end as errs
            from public.import_rows x where x.batch_id = b.id and x.status <> 'error') e
   where r.id = e.id and e.errs <> '[]'::jsonb;
end $$;
revoke all on function app.import_validate_products_final(public.import_batches) from public, anon, authenticated;

-- Үлдэгдэл: салбар + бараа + тоолсон тоо. Тоо нь «одоо ийм байна» (тооллого), зөрүүг хөдөлгөөнөөр бичнэ.
create or replace function app.import_validate_stock(b public.import_batches, p_lo int, p_hi int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.import_rows r set status = 'error', errors = e.errs
    from (select x.id,
            case when x.normalized ->> 'branch' is null then app.import_err('branch', 'required') else '[]'::jsonb end
         || case when x.normalized ->> 'sku' is null and x.normalized ->> 'barcode' is null
                 then app.import_err('sku', 'required') else '[]'::jsonb end
         || case when coalesce(x.normalized ->> 'qty', '') !~ '^\d{1,11}(\.\d{1,3})?$'
                 then app.import_err('qty', 'bad_qty') else '[]'::jsonb end as errs
            from public.import_rows x where x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi) e
   where r.id = e.id and e.errs <> '[]'::jsonb;

  update public.import_rows r set normalized = r.normalized || jsonb_strip_nulls(jsonb_build_object(
           'branch_id', br.id, 'variant_id', va.id, 'track_stock', va.track_stock))
    from public.import_rows x
    left join lateral (select bb.id from public.branches bb
                        where bb.organization_id = b.organization_id and bb.archived_at is null
                          and (upper(bb.code) = upper(x.normalized ->> 'branch') or lower(bb.name) = lower(x.normalized ->> 'branch'))
                        order by (upper(bb.code) = upper(x.normalized ->> 'branch')) desc limit 1) br on true
    left join lateral (select v.id, (p.track_stock and p.kind = 'goods') as track_stock
                         from public.product_variants v join public.products p on p.id = v.product_id
                        where v.id = app.import_variant(b.organization_id, x.normalized ->> 'sku', x.normalized ->> 'barcode')) va on true
   where r.id = x.id and x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi;

  update public.import_rows r set status = 'error', errors = coalesce(r.errors, '[]'::jsonb) || e.errs
    from (select x.id,
            case when x.normalized ->> 'branch_id' is null then app.import_err('branch', 'unknown_branch') else '[]'::jsonb end
         || case when x.normalized ->> 'variant_id' is null then app.import_err('sku', 'unknown_product') else '[]'::jsonb end
         || case when x.normalized ->> 'variant_id' is not null and not (x.normalized ->> 'track_stock')::boolean
                 then app.import_err('sku', 'not_stock_item') else '[]'::jsonb end as errs
            from public.import_rows x where x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi) e
   where r.id = e.id and e.errs <> '[]'::jsonb;

  update public.import_rows r set
         normalized = r.normalized || jsonb_build_object('current', jsonb_build_object('qty', sb.qty)),
         status = case when sb.qty is null then 'new'::public.import_row_status
                       when sb.qty = (r.normalized ->> 'qty')::numeric then 'unchanged'::public.import_row_status
                       else 'update'::public.import_row_status end
    from public.import_rows x
    left join public.stock_balances sb on sb.branch_id = (x.normalized ->> 'branch_id')::uuid
                                      and sb.variant_id = (x.normalized ->> 'variant_id')::uuid
   where r.id = x.id and x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi;
end $$;
revoke all on function app.import_validate_stock(public.import_batches, int, int) from public, anon, authenticated;

create or replace function app.import_validate_stock_final(b public.import_batches) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.import_rows r set status = 'error', errors = app.import_err('sku', 'dup_in_file')
    from (select x.id, row_number() over (partition by x.normalized ->> 'branch_id', x.normalized ->> 'variant_id'
                                          order by x.row_no) as n
            from public.import_rows x where x.batch_id = b.id and x.status <> 'error') e
   where r.id = e.id and e.n > 1;
end $$;
revoke all on function app.import_validate_stock_final(public.import_batches) from public, anon, authenticated;

create or replace function app.is_timestamp(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  perform p::timestamp;
  return p is not null;
exception when others then
  return false;
end $$;
revoke all on function app.is_timestamp(text) from public, anon, authenticated;

-- Борлуулалт: мөр бүр нэг барааны мөр; ижил «баримт»-ын мөрүүд нэг баримт болно.
-- Өмнө нь импортлогдсон баримт (салбар + баримтын дугаар) → «өөрчлөлтгүй» (давхардуулахгүй).
create or replace function app.import_validate_sales(b public.import_batches, p_lo int, p_hi int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.import_rows r set status = 'error', errors = e.errs
    from (select x.id,
            case when length(btrim(coalesce(x.normalized ->> 'receipt', ''))) not between 1 and 64
                 then app.import_err('receipt', 'required') else '[]'::jsonb end
         || case when coalesce(x.normalized ->> 'sold_at', '') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$'
                 then app.import_err('sold_at', 'bad_date') else '[]'::jsonb end
         || case when x.normalized ->> 'branch' is null then app.import_err('branch', 'required') else '[]'::jsonb end
         || case when x.normalized ->> 'sku' is null and x.normalized ->> 'barcode' is null
                 then app.import_err('sku', 'required') else '[]'::jsonb end
         || case when coalesce(x.normalized ->> 'qty', '') !~ '^\d{1,11}(\.\d{1,3})?$'
                      or coalesce(x.normalized ->> 'qty', '0') ~ '^0+(\.0+)?$'
                 then app.import_err('qty', 'bad_qty') else '[]'::jsonb end
         || case when coalesce(x.normalized ->> 'price', '') !~ '^\d{1,12}(\.\d{1,2})?$'
                 then app.import_err('price', 'bad_money') else '[]'::jsonb end
         || case when x.normalized ->> 'discount' is not null and x.normalized ->> 'discount' !~ '^\d{1,12}(\.\d{1,2})?$'
                 then app.import_err('discount', 'bad_money') else '[]'::jsonb end
         || case when x.normalized ->> 'payment' is not null
                      and x.normalized ->> 'payment' not in ('cash','card','qpay','socialpay','bank_transfer','other')
                 then app.import_err('payment', 'bad_payment') else '[]'::jsonb end as errs
            from public.import_rows x where x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi) e
   where r.id = e.id and e.errs <> '[]'::jsonb;

  -- Огноо хуанлид байхгүй (2026-02-30) бол хөрвүүлэхэд алдаа заана — тус тусад нь шалгана.
  update public.import_rows r set status = 'error', errors = app.import_err('sold_at', 'bad_date')
   where r.batch_id = b.id and r.status is null and r.row_no between p_lo and p_hi
     and not app.is_timestamp(r.normalized ->> 'sold_at');

  update public.import_rows r set
         normalized = r.normalized || jsonb_strip_nulls(jsonb_build_object('branch_id', br.id, 'variant_id', va.id))
    from public.import_rows x
    left join lateral (select bb.id from public.branches bb
                        where bb.organization_id = b.organization_id and bb.archived_at is null
                          and (upper(bb.code) = upper(x.normalized ->> 'branch') or lower(bb.name) = lower(x.normalized ->> 'branch'))
                        order by (upper(bb.code) = upper(x.normalized ->> 'branch')) desc limit 1) br on true
    left join lateral (select v.id from public.product_variants v
                        where v.id = app.import_variant(b.organization_id, x.normalized ->> 'sku', x.normalized ->> 'barcode')) va on true
   where r.id = x.id and x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi;

  update public.import_rows r set status = 'error', errors = coalesce(r.errors, '[]'::jsonb) || e.errs
    from (select x.id,
            case when x.normalized ->> 'branch_id' is null then app.import_err('branch', 'unknown_branch') else '[]'::jsonb end
         || case when x.normalized ->> 'variant_id' is null then app.import_err('sku', 'unknown_product') else '[]'::jsonb end
         || case when coalesce((x.normalized ->> 'discount')::numeric, 0)
                      > round((x.normalized ->> 'qty')::numeric * (x.normalized ->> 'price')::numeric, 2)
                 then app.import_err('discount', 'discount_too_big') else '[]'::jsonb end as errs
            from public.import_rows x where x.batch_id = b.id and x.status is null and x.row_no between p_lo and p_hi) e
   where r.id = e.id and e.errs <> '[]'::jsonb;
end $$;
revoke all on function app.import_validate_sales(public.import_batches, int, int) from public, anon, authenticated;

-- Бүх мөрийг харж: баримтын нэгдмэл байдал, өмнө оруулсан баримт.
create or replace function app.import_validate_sales_final(b public.import_batches) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Нэг баримтын мөрүүдийн салбар, огноо, төлбөр ижил байх ёстой; баримтын аль нэг мөр алдаатай бол
  -- баримтыг бүтнээр нь оруулахгүй. Цонхны функцээр нэг удаа уншина (50 мянган мөрт join-оос хурдан).
  update public.import_rows r set status = 'error',
         errors = app.import_err('receipt', case when e.mismatch then 'receipt_mismatch' else 'receipt_has_error' end)
    from (select x.id, x.status,
                 min(coalesce(x.normalized ->> 'branch_id', '')) over w <> max(coalesce(x.normalized ->> 'branch_id', '')) over w
              or min(x.normalized ->> 'sold_at') over w <> max(x.normalized ->> 'sold_at') over w
              or min(coalesce(x.normalized ->> 'payment', '')) over w <> max(coalesce(x.normalized ->> 'payment', '')) over w
                 as mismatch,
                 bool_or(x.status = 'error') over w as any_error
            from public.import_rows x
           where x.batch_id = b.id and length(btrim(coalesce(x.normalized ->> 'receipt', ''))) > 0
          window w as (partition by btrim(x.normalized ->> 'receipt'))) e
   where r.id = e.id and e.status is null and (e.mismatch or e.any_error);

  update public.import_rows r set
         normalized = r.normalized || jsonb_build_object('external_id', (r.normalized ->> 'branch_id') || '/' || btrim(r.normalized ->> 'receipt')),
         status = case when exists (select 1 from public.sales s
                                     where s.integration_source_id = b.source_id
                                       and s.external_id = (r.normalized ->> 'branch_id') || '/' || btrim(r.normalized ->> 'receipt'))
                       then 'unchanged'::public.import_row_status else 'new'::public.import_row_status end
   where r.batch_id = b.id and r.status is null;
end $$;
revoke all on function app.import_validate_sales_final(public.import_batches) from public, anon, authenticated;


-- Хэсэгчлэн шалгана: дуудалт бүр p_limit мөрийг (мөрийн дугаараар), сүүлийн дуудалт файл даяарх шалгалт,
-- тоог гаргана. {done:false, checked, total} эсвэл {done:true, new, update, unchanged, error}.
create or replace function public.import_validate(p_batch uuid, p_limit int default 10000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b       public.import_batches;
  v_lo    int;
  v_hi    int;
  v_last  int;
  v_counts record;
begin
  b := app.import_batch_for(p_batch);
  if b.status <> 'parsing' then
    raise exception 'Багц шалгах төлөвт биш' using errcode = '22023', hint = 'import.bad_state';
  end if;
  if b.checked_upto = 0 then
    if (select count(*) from public.import_rows r where r.batch_id = b.id) <> b.total_rows then
      raise exception 'Бүх мөр ирээгүй' using errcode = '22023', hint = 'import.incomplete';
    end if;
    -- Шинэ мөрүүдийн статистик (төлөвлөгч буруу план сонгохоос сэргийлнэ; хүснэгт цэвэрлэгддэг тул жижиг).
    analyze public.import_rows;
  end if;
  select max(r.row_no) into v_last from public.import_rows r where r.batch_id = b.id;
  v_lo := b.checked_upto + 1;
  v_hi := b.checked_upto + least(greatest(coalesce(p_limit, 10000), 100), 20000);

  if v_lo <= v_last then
    case b.entity
      when 'products' then perform app.import_validate_products(b, v_lo, v_hi);
      when 'stock'    then perform app.import_validate_stock(b, v_lo, v_hi);
      when 'sales'    then perform app.import_validate_sales(b, v_lo, v_hi);
    end case;
    update public.import_batches set checked_upto = v_hi where id = b.id;
    if v_hi < v_last then
      return jsonb_build_object('done', false,
        'checked', (select count(*) from public.import_rows r where r.batch_id = b.id and r.row_no <= v_hi),
        'total', b.total_rows);
    end if;
  end if;

  case b.entity
    when 'products' then perform app.import_validate_products_final(b);
    when 'stock'    then perform app.import_validate_stock_final(b);
    when 'sales'    then perform app.import_validate_sales_final(b);
  end case;

  select count(*) filter (where status = 'new') as n_new, count(*) filter (where status = 'update') as n_upd,
         count(*) filter (where status = 'unchanged') as n_same, count(*) filter (where status = 'error') as n_err
    into v_counts from public.import_rows where batch_id = b.id;
  update public.import_batches set status = 'validated', new_rows = v_counts.n_new, updated_rows = v_counts.n_upd,
         unchanged_rows = v_counts.n_same, error_rows = v_counts.n_err
   where id = b.id;
  return jsonb_build_object('done', true, 'new', v_counts.n_new, 'update', v_counts.n_upd,
                            'unchanged', v_counts.n_same, 'error', v_counts.n_err);
end $$;
revoke all on function public.import_validate(uuid, int) from public, anon;
grant execute on function public.import_validate(uuid, int) to authenticated;

-- ---------------------------------------------------------------------
-- 20.8 Батлах (хэсэгчлэн). Алдаагүй (new/update) мөрүүдийг p_limit-ээр. {done, committed, total}.
-- Эхний дуудалт статусыг committing болгоно → ижил файлыг хоёр удаа батлахгүй (unique индекс).
-- ---------------------------------------------------------------------
create or replace function app.import_commit_products(b public.import_batches, p_limit int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := clock_timestamp();
  v_n   int;
  rec   record;
begin
  create temp table if not exists _imp (
    row_id bigint, row_no int, status public.import_row_status, name text, sku text, barcode text,
    category text, brand text, unit_id uuid, category_id uuid, brand_id uuid, price numeric, vat public.vat_type,
    variant_id uuid, product_id uuid
  ) on commit drop;
  truncate pg_temp._imp;

  insert into pg_temp._imp
  select r.id, r.row_no, r.status, nullif(btrim(r.normalized ->> 'name'), ''), r.normalized ->> 'sku', r.normalized ->> 'barcode',
         nullif(btrim(r.normalized ->> 'category'), ''), nullif(btrim(r.normalized ->> 'brand'), ''),
         (r.normalized ->> 'unit_id')::uuid, (r.normalized ->> 'category_id')::uuid, (r.normalized ->> 'brand_id')::uuid,
         (r.normalized ->> 'price')::numeric, (r.normalized ->> 'vat')::public.vat_type,
         (r.normalized ->> 'variant_id')::uuid, (r.normalized ->> 'product_id')::uuid
    from public.import_rows r
   where r.batch_id = b.id and r.committed_at is null and r.status in ('new', 'update')
   order by r.row_no limit p_limit
   for update of r skip locked;
  get diagnostics v_n = row_count;
  if v_n = 0 then return 0; end if;

  -- Шинэ ангилал (дээд түвшин), брэнд — нэрээр, давхардуулахгүй
  insert into public.categories (organization_id, name)
  select distinct on (lower(i.category)) b.organization_id, i.category
    from pg_temp._imp i
   where i.category is not null
     and not exists (select 1 from public.categories c where c.organization_id = b.organization_id
                       and c.archived_at is null and lower(c.name) = lower(i.category));
  update pg_temp._imp i set category_id = (select c.id from public.categories c
                                             where c.organization_id = b.organization_id and c.archived_at is null
                                               and lower(c.name) = lower(i.category)
                                             order by c.parent_id nulls first, c.id limit 1)
   where i.category is not null and i.category_id is null;

  insert into public.brands (organization_id, name)
  select distinct on (lower(i.brand)) b.organization_id, i.brand
    from pg_temp._imp i
   where i.brand is not null
     and not exists (select 1 from public.brands x where x.organization_id = b.organization_id and lower(x.name) = lower(i.brand))
  on conflict (organization_id, name) do nothing;
  update pg_temp._imp i set brand_id = (select x.id from public.brands x
                                          where x.organization_id = b.organization_id and lower(x.name) = lower(i.brand)
                                          order by x.archived_at nulls first, x.id limit 1)
   where i.brand is not null and i.brand_id is null;

  -- Шинэ бараа + үндсэн хувилбар + бар код + үнэ
  update pg_temp._imp set product_id = app.uuid_v7(), variant_id = app.uuid_v7(),
         sku = coalesce(sku, 'P' || upper(substr(replace(app.uuid_v7()::text, '-', ''), 21, 8)))
   where status = 'new';
  insert into public.products (id, organization_id, name, kind, category_id, brand_id, base_unit_id, vat_type,
                               city_tax_applies, track_stock, created_by)
  select i.product_id, b.organization_id, i.name, 'goods', i.category_id, i.brand_id, i.unit_id,
         coalesce(i.vat, 'standard'), false, true, v_uid
    from pg_temp._imp i where i.status = 'new';
  insert into public.product_variants (id, organization_id, product_id, sku, is_default)
  select i.variant_id, b.organization_id, i.product_id, i.sku, true from pg_temp._imp i where i.status = 'new';

  -- Байгаа барааны хуучин утгыг буцаалтад хадгална
  update public.import_rows r set normalized = r.normalized || jsonb_build_object('before', jsonb_build_object(
           'name', p.name, 'category_id', p.category_id, 'brand_id', p.brand_id, 'unit_id', p.base_unit_id,
           'vat', p.vat_type,
           'price', (select vp.price from public.variant_prices vp where vp.variant_id = i.variant_id
                       and vp.branch_id is null and upper_inf(vp.valid) order by lower(vp.valid) desc limit 1),
           'barcode_added', i.barcode is not null and not exists (
              select 1 from public.barcodes bc where bc.variant_id = i.variant_id and bc.barcode = i.barcode)))
    from pg_temp._imp i join public.products p on p.id = i.product_id
   where r.id = i.row_id and i.status = 'update';

  update public.products p set
         name = coalesce(i.name, p.name),
         category_id = case when i.category is not null then i.category_id else p.category_id end,
         brand_id = case when i.brand is not null then i.brand_id else p.brand_id end,
         base_unit_id = coalesce(i.unit_id, p.base_unit_id),
         vat_type = coalesce(i.vat, p.vat_type)
    from pg_temp._imp i
   where i.status = 'update' and p.id = i.product_id
     and (p.name, p.category_id, p.brand_id, p.base_unit_id, p.vat_type) is distinct from
         (coalesce(i.name, p.name), case when i.category is not null then i.category_id else p.category_id end,
          case when i.brand is not null then i.brand_id else p.brand_id end,
          coalesce(i.unit_id, p.base_unit_id), coalesce(i.vat, p.vat_type));

  insert into public.barcodes (organization_id, variant_id, barcode)
  select b.organization_id, i.variant_id, i.barcode from pg_temp._imp i where i.barcode is not null
  on conflict do nothing;

  insert into public.variant_prices (organization_id, variant_id, branch_id, price, valid, created_by)
  select b.organization_id, i.variant_id, null, i.price, tstzrange(v_now, null, '[)'), v_uid
    from pg_temp._imp i where i.status = 'new' and i.price is not null;
  for rec in select i.variant_id, i.price from pg_temp._imp i where i.status = 'update' and i.price is not null loop
    perform app.set_price(b.organization_id, rec.variant_id, null, rec.price, v_uid);
  end loop;

  update public.import_rows r set committed_at = v_now, target_id = i.variant_id,
         normalized = case when i.status = 'new'
                           then r.normalized || jsonb_build_object('variant_id', i.variant_id, 'product_id', i.product_id, 'sku', i.sku)
                           else r.normalized end
    from pg_temp._imp i where r.id = i.row_id;
  return v_n;
end $$;
revoke all on function app.import_commit_products(public.import_batches, int) from public, anon, authenticated;

create or replace function app.import_commit_stock(b public.import_batches, p_limit int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_now   timestamptz := clock_timestamp();
  v_bdate date := (now() at time zone (select o.timezone from public.organizations o where o.id = b.organization_id))::date;
  v_n     int;
begin
  create temp table if not exists _imps (row_id bigint, row_no int, branch_id uuid, variant_id uuid, qty numeric, cur numeric)
    on commit drop;
  truncate pg_temp._imps;
  insert into pg_temp._imps
  select r.id, r.row_no, (r.normalized ->> 'branch_id')::uuid, (r.normalized ->> 'variant_id')::uuid,
         (r.normalized ->> 'qty')::numeric, null
    from public.import_rows r
   where r.batch_id = b.id and r.committed_at is null and r.status in ('new', 'update')
   order by r.row_no limit p_limit
   for update of r skip locked;
  get diagnostics v_n = row_count;
  if v_n = 0 then return 0; end if;

  -- Одоогийн үлдэгдлийг түгжиж уншина (тооллогын үеийн борлуулалттай зөрөхгүй)
  perform 1 from public.stock_balances sb join pg_temp._imps i on sb.branch_id = i.branch_id and sb.variant_id = i.variant_id
   for update of sb;
  update pg_temp._imps i set cur = sb.qty
    from public.stock_balances sb where sb.branch_id = i.branch_id and sb.variant_id = i.variant_id;

  insert into public.stock_movements (organization_id, branch_id, variant_id, movement_type, qty, business_date,
                                      occurred_at, source_type, source_id, source_line, created_by)
  select b.organization_id, i.branch_id, i.variant_id,
         (case when i.cur is null then 'opening' else 'adjustment' end)::public.movement_type,
         i.qty - coalesce(i.cur, 0), v_bdate, v_now, 'import_batch', b.id, i.row_no, v_uid
    from pg_temp._imps i where i.qty <> coalesce(i.cur, 0);

  insert into public.stock_balances as sb (organization_id, branch_id, variant_id, qty)
  select b.organization_id, i.branch_id, i.variant_id, i.qty from pg_temp._imps i
  on conflict (branch_id, variant_id) do update set qty = excluded.qty, updated_at = now();

  update public.import_rows r set committed_at = v_now, target_id = i.variant_id
    from pg_temp._imps i where r.id = i.row_id;
  return v_n;
end $$;
revoke all on function app.import_commit_stock(public.import_batches, int) from public, anon, authenticated;

-- Борлуулалт: баримтаар бүхлээр нь (p_limit ≈ мөрийн тоо, баримтыг хуваахгүй).
-- Татвар, өртөг, үлдэгдэл, өдрийн нэгтгэлийг app.post_sale-тэй ижил дүрмээр, гэхдээ багцаар тооцно.
-- Импортын баримт нь өөр POS-оор гарсан тул И-баримт илгээхгүй (not_required).
create or replace function app.import_commit_sales(b public.import_batches, p_limit int) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_now   timestamptz := clock_timestamp();
  o       public.organizations;
  v_vat   numeric := 0.10;
  v_ctax  numeric;
  v_n     int;
  rec     record;
begin
  select * into o from public.organizations where id = b.organization_id;
  v_ctax := coalesce((o.settings ->> 'city_tax_rate')::numeric, 0);

  create temp table if not exists _impl (
    row_id bigint, row_no int, receipt text, external_id text, branch_id uuid, variant_id uuid, sold_local timestamp,
    payment public.payment_method, qty numeric, price numeric, discount numeric,
    sale_id uuid, line_no int, line_sub numeric, line_total numeric, vat_amount numeric, ctax_amount numeric,
    vat_type public.vat_type, unit_cost numeric, kind public.product_kind, track boolean
  ) on commit drop;
  truncate pg_temp._impl;

  with rcpt as (
    select r.normalized ->> 'external_id' as ext, min(r.row_no) as first_row
      from public.import_rows r
     where r.batch_id = b.id and r.committed_at is null and r.status = 'new'
     group by 1 order by 2 limit greatest(p_limit / 2, 1)
  )
  insert into pg_temp._impl (row_id, row_no, receipt, external_id, branch_id, variant_id, sold_local, payment, qty, price, discount)
  select r.id, r.row_no, btrim(r.normalized ->> 'receipt'), r.normalized ->> 'external_id',
         (r.normalized ->> 'branch_id')::uuid, (r.normalized ->> 'variant_id')::uuid,
         (r.normalized ->> 'sold_at')::timestamp, coalesce(r.normalized ->> 'payment', 'other')::public.payment_method,
         (r.normalized ->> 'qty')::numeric, (r.normalized ->> 'price')::numeric,
         coalesce((r.normalized ->> 'discount')::numeric, 0)
    from public.import_rows r join rcpt on rcpt.ext = r.normalized ->> 'external_id'
   where r.batch_id = b.id and r.committed_at is null and r.status = 'new'
   for update of r skip locked;
  get diagnostics v_n = row_count;
  if v_n = 0 then return 0; end if;

  -- Өмнө нь (энэ хооронд) оруулсан баримтыг алгасна
  update public.import_rows r set committed_at = v_now, status = 'unchanged'
    from pg_temp._impl i
   where r.id = i.row_id and exists (select 1 from public.sales s where s.integration_source_id = b.source_id
                                                                   and s.external_id = i.external_id);
  delete from pg_temp._impl i where exists (select 1 from public.sales s where s.integration_source_id = b.source_id
                                                                         and s.external_id = i.external_id);

  update pg_temp._impl i set sale_id = s.sale_id
    from (select external_id, app.uuid_v7() as sale_id from pg_temp._impl group by external_id) s
   where s.external_id = i.external_id;
  update pg_temp._impl i set line_no = x.ln
    from (select row_id, row_number() over (partition by external_id order by row_no) as ln from pg_temp._impl) x
   where x.row_id = i.row_id;

  update pg_temp._impl i set
         vat_type = p.vat_type, kind = p.kind, track = p.track_stock,
         line_sub = round(i.qty * i.price, 2),
         line_total = round(i.qty * i.price, 2) - i.discount,
         vat_amount = case when o.is_vat_payer and p.vat_type = 'standard'
                           then round((round(i.qty * i.price, 2) - i.discount) * v_vat
                                      / (1 + v_vat + case when p.city_tax_applies then v_ctax else 0 end), 2) else 0 end,
         ctax_amount = case when o.is_city_tax_payer and p.city_tax_applies
                            then round((round(i.qty * i.price, 2) - i.discount) * v_ctax
                                       / (1 + case when o.is_vat_payer and p.vat_type = 'standard' then v_vat else 0 end + v_ctax), 2)
                            else 0 end,
         unit_cost = (select sb.avg_cost from public.stock_balances sb where sb.branch_id = i.branch_id and sb.variant_id = i.variant_id)
    from public.product_variants v join public.products p on p.id = v.product_id
   where v.id = i.variant_id;

  insert into public.sales (id, organization_id, branch_id, kind, receipt_no, status, source, sold_at, business_date,
                            subtotal, discount_total, vat_total, city_tax_total, total, ebarimt_status,
                            import_batch_id, integration_source_id, external_id, created_by)
  select i.sale_id, b.organization_id, min(i.branch_id::text)::uuid, 'sale', left(min(i.receipt), 64), 'completed', 'import',
         min(i.sold_local) at time zone o.timezone, min(i.sold_local)::date,
         sum(i.line_sub), sum(i.discount), sum(i.vat_amount), sum(i.ctax_amount), sum(i.line_sub) - sum(i.discount),
         'not_required', b.id, b.source_id, i.external_id, v_uid
    from pg_temp._impl i group by i.sale_id, i.external_id;

  insert into public.sale_items (organization_id, branch_id, sale_id, business_date, line_no, variant_id, qty, base_qty,
                                 unit_price, discount_amount, line_total, vat_amount, city_tax_amount, vat_type, unit_cost)
  select b.organization_id, i.branch_id, i.sale_id, i.sold_local::date, i.line_no, i.variant_id, i.qty, i.qty,
         i.price, i.discount, i.line_total, i.vat_amount, i.ctax_amount, i.vat_type, i.unit_cost
    from pg_temp._impl i;

  insert into public.sale_payments (organization_id, sale_id, method, amount)
  select b.organization_id, i.sale_id, min(i.payment::text)::public.payment_method, sum(i.line_total)
    from pg_temp._impl i group by i.sale_id having sum(i.line_total) <> 0;

  -- Үлдэгдэл: багц бараа бол бүрэлдэхүүнээр
  create temp table if not exists _impm (branch_id uuid, variant_id uuid, sale_id uuid, line_no int, bdate date,
                                         sold_at timestamptz, qty numeric, unit_cost numeric) on commit drop;
  truncate pg_temp._impm;
  insert into pg_temp._impm
  select i.branch_id, bc.component_variant_id, i.sale_id, i.line_no, i.sold_local::date, i.sold_local at time zone o.timezone,
         bc.qty * i.qty, i.unit_cost
    from pg_temp._impl i join public.bundle_components bc on bc.bundle_variant_id = i.variant_id
   where i.kind = 'bundle'
  union all
  select i.branch_id, i.variant_id, i.sale_id, i.line_no, i.sold_local::date, i.sold_local at time zone o.timezone,
         i.qty, i.unit_cost
    from pg_temp._impl i where i.kind <> 'bundle' and i.track;

  insert into public.stock_balances as sb (organization_id, branch_id, variant_id, qty)
  select b.organization_id, m.branch_id, m.variant_id, -sum(m.qty) from pg_temp._impm m group by m.branch_id, m.variant_id
  on conflict (branch_id, variant_id) do update set qty = sb.qty + excluded.qty, updated_at = now();

  insert into public.stock_movements (organization_id, branch_id, variant_id, movement_type, qty, unit_cost,
                                      business_date, occurred_at, source_type, source_id, source_line, created_by)
  select b.organization_id, m.branch_id, m.variant_id, 'sale', -sum(m.qty), min(m.unit_cost), m.bdate, min(m.sold_at),
         'sale', m.sale_id, m.line_no, v_uid
    from pg_temp._impm m group by m.branch_id, m.variant_id, m.sale_id, m.line_no, m.bdate;

  -- Өдрийн нэгтгэл (дашбоард)
  insert into public.daily_branch_sales as d (organization_id, branch_id, business_date, gross, discounts, returns, net, receipts, return_receipts)
  select b.organization_id, s.branch_id, s.business_date, sum(s.subtotal), sum(s.discount_total), 0, sum(s.total), count(*), 0
    from public.sales s where s.id in (select distinct sale_id from pg_temp._impl)
   group by s.branch_id, s.business_date
  on conflict (branch_id, business_date) do update set
    gross = d.gross + excluded.gross, discounts = d.discounts + excluded.discounts, net = d.net + excluded.net,
    receipts = d.receipts + excluded.receipts, updated_at = now();

  for rec in select distinct i.branch_id, i.sold_local::date as bdate from pg_temp._impl i loop
    perform pgmq.send('aggregates', jsonb_build_object('branch_id', rec.branch_id, 'business_date', rec.bdate));
  end loop;

  update public.import_rows r set committed_at = v_now, target_id = i.sale_id
    from pg_temp._impl i where r.id = i.row_id;
  return v_n;
end $$;
revoke all on function app.import_commit_sales(public.import_batches, int) from public, anon, authenticated;

create or replace function public.import_commit(p_batch uuid, p_limit int default 2000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b       public.import_batches;
  v_limit int := least(greatest(coalesce(p_limit, 2000), 1), 5000);
  v_n     int;
  v_left  boolean;
begin
  b := app.import_batch_for(p_batch);
  if b.status = 'committed' then
    return jsonb_build_object('done', true, 'committed', b.committed_rows, 'total', b.new_rows + b.updated_rows);
  end if;
  if b.status not in ('validated', 'committing') then
    raise exception 'Багц батлах төлөвт биш' using errcode = '22023', hint = 'import.bad_state';
  end if;
  if b.new_rows + b.updated_rows = 0 then
    raise exception 'Батлах мөр алга' using errcode = '22023', hint = 'import.nothing_to_commit';
  end if;
  if b.entity = 'sales' and not exists (select 1 from public.organizations o where o.id = b.organization_id and o.status = 'active') then
    raise exception 'Байгууллага идэвхгүй' using errcode = 'P0001', hint = 'org.inactive';
  end if;
  if b.status = 'validated' then
    begin
      update public.import_batches set status = 'committing' where id = b.id;
    exception when unique_violation then
      raise exception 'Энэ файл импортлогдсон' using errcode = '23505', hint = 'import.duplicate_file';
    end;
  end if;

  perform set_config('app.bulk_import', 'on', true);
  case b.entity
    when 'products' then v_n := app.import_commit_products(b, v_limit);
    when 'stock'    then v_n := app.import_commit_stock(b, v_limit);
    when 'sales'    then v_n := app.import_commit_sales(b, v_limit);
  end case;
  perform set_config('app.bulk_import', 'off', true);

  v_left := exists (select 1 from public.import_rows r
                     where r.batch_id = b.id and r.committed_at is null and r.status in ('new', 'update'));
  update public.import_batches set
         committed_rows = (select count(*) from public.import_rows r where r.batch_id = b.id and r.committed_at is not null
                                                                    and r.status in ('new', 'update')),
         status = case when v_left then 'committing'::public.import_status else 'committed'::public.import_status end,
         committed_at = case when v_left then null else now() end
   where id = b.id
  returning * into b;
  if not v_left then
    perform app.audit_event(b.organization_id, null, 'import.commit', 'import_batches', b.id::text,
      jsonb_build_object('entity', b.entity, 'file_name', b.file_name, 'new', b.new_rows, 'update', b.updated_rows,
                         'committed', b.committed_rows));
  end if;
  return jsonb_build_object('done', not v_left, 'committed', b.committed_rows, 'total', b.new_rows + b.updated_rows);
exception
  when unique_violation then
    raise exception 'Давхардал гарлаа. Файлыг дахин шалгана уу' using errcode = '23505', hint = 'import.conflict';
end $$;
revoke all on function public.import_commit(uuid, int) from public, anon;
grant execute on function public.import_commit(uuid, int) to authenticated;

-- Батлахгүй орхих: зөвхөн батлаагүй багц. Мөрүүдийг устгана (DB-ийн хэмжээ).
create or replace function public.import_discard(p_batch uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.import_batches;
begin
  b := app.import_batch_for(p_batch);
  if b.status not in ('uploaded', 'parsing', 'validated', 'failed') then
    raise exception 'Багцыг орхих боломжгүй' using errcode = '22023', hint = 'import.bad_state';
  end if;
  delete from public.import_rows where batch_id = b.id;
  update public.import_batches set status = 'failed' where id = b.id;
end $$;
revoke all on function public.import_discard(uuid) from public, anon;
grant execute on function public.import_discard(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 20.9 Буцаах (7 хоногийн дотор), хэсэгчлэн. Санхүүгийн мөрийг устгахгүй:
--   борлуулалт → хүчингүй (voided) + үлдэгдлийг эсрэг хөдөлгөөнөөр + өдрийн нэгтгэлээс хасна;
--   үлдэгдэл → эсрэг хөдөлгөөн; бараа → шинэ барааг архивлаж, өөрчилсөн барааны хуучин утгыг сэргээнэ.
-- ---------------------------------------------------------------------
-- Хэсэгчлэн: дуудалт бүр p_limit мөр (борлуулалтад — тэдгээр мөрийн баримтууд). {done, reverted}.
-- Дуусахад багц rolled_back болж, нэг аудит мөр бичигдэнэ. Тасарвал дахин дуудахад үргэлжилнэ.
create or replace function public.import_rollback(p_batch uuid, p_limit int default 5000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b       public.import_batches;
  v_uid   uuid := (select auth.uid());
  v_now   timestamptz := clock_timestamp();
  v_limit int := least(greatest(coalesce(p_limit, 5000), 1), 5000);
  v_bdate date;
  v_n     int;
  v_left  boolean;
  rec     record;
begin
  b := app.import_batch_for(p_batch);
  if b.status <> 'committed' then
    raise exception 'Зөвхөн батлагдсан импортыг буцаана' using errcode = '22023', hint = 'import.bad_state';
  end if;
  if b.committed_at < now() - interval '7 days' then
    raise exception '7 хоног өнгөрсөн' using errcode = '22023', hint = 'import.rollback_expired';
  end if;
  select (now() at time zone o.timezone)::date into v_bdate from public.organizations o where o.id = b.organization_id;
  perform set_config('app.bulk_import', 'on', true);

  create temp table if not exists _rb (row_id bigint, row_no int, status public.import_row_status, target_id uuid,
                                       product_id uuid, normalized jsonb) on commit drop;
  truncate pg_temp._rb;
  insert into pg_temp._rb
  select r.id, r.row_no, r.status, r.target_id, (r.normalized ->> 'product_id')::uuid, r.normalized
    from public.import_rows r
   where r.batch_id = b.id and r.committed_at is not null and r.reverted_at is null and r.status in ('new', 'update')
   order by r.row_no limit v_limit
   for update of r skip locked;
  get diagnostics v_n = row_count;

  if b.entity = 'sales' then
    -- Хэсгийн хил дээр хуваагдсан баримтын бусад мөрийг ч хамруулна
    insert into pg_temp._rb
    select r.id, r.row_no, r.status, r.target_id, null, r.normalized
      from public.import_rows r
     where r.batch_id = b.id and r.reverted_at is null and r.committed_at is not null
       and r.target_id in (select t.target_id from pg_temp._rb t)
       and r.id not in (select t.row_id from pg_temp._rb t);

    create temp table if not exists _rbs (id uuid primary key) on commit drop;
    truncate pg_temp._rbs;
    with v as (
      update public.sales s set status = 'voided', voided_at = v_now, voided_by = v_uid, void_reason = 'Импорт буцаасан'
       where s.id in (select distinct t.target_id from pg_temp._rb t) and s.import_batch_id = b.id and s.status = 'completed'
      returning s.id)
    insert into pg_temp._rbs select id from v;

    insert into public.stock_balances as sb (organization_id, branch_id, variant_id, qty)
    select b.organization_id, m.branch_id, m.variant_id, -sum(m.qty)
      from public.stock_movements m
     where m.source_type = 'sale' and m.movement_type = 'sale' and m.source_id in (select id from pg_temp._rbs)
     group by m.branch_id, m.variant_id
    on conflict (branch_id, variant_id) do update set qty = sb.qty + excluded.qty, updated_at = now();

    insert into public.stock_movements (organization_id, branch_id, variant_id, movement_type, qty, unit_cost,
                                        business_date, occurred_at, source_type, source_id, source_line, created_by)
    select m.organization_id, m.branch_id, m.variant_id, 'void', -m.qty, m.unit_cost, m.business_date, v_now,
           'sale', m.source_id, m.source_line, v_uid
      from public.stock_movements m
     where m.source_type = 'sale' and m.movement_type = 'sale' and m.source_id in (select id from pg_temp._rbs);

    update public.daily_branch_sales d set
           gross = d.gross - x.gross, discounts = d.discounts - x.disc, net = d.net - x.net,
           receipts = d.receipts - x.cnt, updated_at = now()
      from (select s.branch_id, s.business_date, sum(s.subtotal) gross, sum(s.discount_total) disc, sum(s.total) net,
                   count(*) cnt
              from public.sales s where s.id in (select id from pg_temp._rbs) group by 1, 2) x
     where d.branch_id = x.branch_id and d.business_date = x.business_date;

    for rec in select distinct s.branch_id, s.business_date from public.sales s where s.id in (select id from pg_temp._rbs) loop
      perform pgmq.send('aggregates', jsonb_build_object('branch_id', rec.branch_id, 'business_date', rec.business_date));
    end loop;

  elsif b.entity = 'stock' then
    insert into public.stock_balances as sb (organization_id, branch_id, variant_id, qty)
    select b.organization_id, m.branch_id, m.variant_id, -sum(m.qty)
      from public.stock_movements m
     where m.source_type = 'import_batch' and m.source_id = b.id and m.source_line in (select t.row_no from pg_temp._rb t)
     group by m.branch_id, m.variant_id
    on conflict (branch_id, variant_id) do update set qty = sb.qty + excluded.qty, updated_at = now();

    insert into public.stock_movements (organization_id, branch_id, variant_id, movement_type, qty, business_date,
                                        occurred_at, source_type, source_id, source_line, created_by)
    select m.organization_id, m.branch_id, m.variant_id, 'adjustment', -m.qty, v_bdate, v_now,
           'import_rollback', b.id, m.source_line, v_uid
      from public.stock_movements m
     where m.source_type = 'import_batch' and m.source_id = b.id and m.source_line in (select t.row_no from pg_temp._rb t);

  else
    -- Шинээр үүсгэсэн бараа: бар кодыг чөлөөлж, архивлана
    delete from public.barcodes bc using pg_temp._rb t where t.status = 'new' and bc.variant_id = t.target_id;
    update public.product_variants v set archived_at = v_now, is_default = false
      from pg_temp._rb t where t.status = 'new' and v.id = t.target_id;
    update public.products p set archived_at = v_now
      from pg_temp._rb t where t.status = 'new' and p.id = t.product_id;

    -- Өөрчилсөн бараа: хуучин утга
    update public.products p set
           name = t.normalized #>> '{before,name}',
           category_id = (t.normalized #>> '{before,category_id}')::uuid,
           brand_id = (t.normalized #>> '{before,brand_id}')::uuid,
           base_unit_id = (t.normalized #>> '{before,unit_id}')::uuid,
           vat_type = (t.normalized #>> '{before,vat}')::public.vat_type
      from pg_temp._rb t
     where t.status = 'update' and t.normalized ? 'before' and p.id = t.product_id;
    delete from public.barcodes bc using pg_temp._rb t
     where t.status = 'update' and (t.normalized #>> '{before,barcode_added}')::boolean
       and bc.variant_id = t.target_id and bc.barcode = t.normalized ->> 'barcode';
    for rec in select t.target_id, (t.normalized #>> '{before,price}')::numeric as price
                 from pg_temp._rb t
                where t.status = 'update' and t.normalized ->> 'price' is not null loop
      perform app.set_price(b.organization_id, rec.target_id, null, rec.price, v_uid);
    end loop;
  end if;

  update public.import_rows r set reverted_at = v_now from pg_temp._rb t where r.id = t.row_id;
  perform set_config('app.bulk_import', 'off', true);

  v_left := exists (select 1 from public.import_rows r
                     where r.batch_id = b.id and r.committed_at is not null and r.reverted_at is null
                       and r.status in ('new', 'update'));
  if not v_left then
    update public.import_batches set status = 'rolled_back', rolled_back_at = v_now where id = b.id;
    perform app.audit_event(b.organization_id, null, 'import.rollback', 'import_batches', b.id::text,
      jsonb_build_object('entity', b.entity, 'file_name', b.file_name, 'reverted', b.committed_rows));
  end if;
  return jsonb_build_object('done', not v_left,
    'reverted', (select count(*) from public.import_rows r where r.batch_id = b.id and r.reverted_at is not null),
    'total', b.committed_rows);
end $$;
revoke all on function public.import_rollback(uuid, int) from public, anon;
grant execute on function public.import_rollback(uuid, int) to authenticated;

-- ---------------------------------------------------------------------
-- 20.10 Үлдэгдэл гараар (тооллого): p = {branch_id, note?, lines:[{variant_id, qty}]}, qty = тоолсон тоо.
-- Зөрүүг хөдөлгөөнөөр бичнэ (opening/adjustment). Эрх: тухайн салбарт stock.adjust.
-- Бүрэн тооллогын урсгал (stocktakes) 1.6-д.
-- ---------------------------------------------------------------------
create or replace function public.adjust_stock(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_branch uuid := nullif(p ->> 'branch_id', '')::uuid;
  v_doc    uuid := app.uuid_v7();
  v_now    timestamptz := clock_timestamp();
  v_bdate  date;
  v_n      int;
begin
  if v_uid is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  if v_branch is null or not exists (select 1 from public.branches b where b.id = v_branch and b.organization_id = p_org
                                                                       and b.archived_at is null) then
    raise exception 'Салбар олдсонгүй' using errcode = '22023', hint = 'stock.bad_branch';
  end if;
  if not app.has_permission(p_org, 'stock.adjust', v_branch) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  if jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') not between 1 and 200 then
    raise exception 'Мөр 1–200' using errcode = '22023', hint = 'stock.bad_lines';
  end if;
  select (v_now at time zone o.timezone)::date into v_bdate from public.organizations o where o.id = p_org;

  create temp table if not exists _adj (line int, variant_id uuid, qty numeric, cur numeric) on commit drop;
  truncate pg_temp._adj;
  insert into pg_temp._adj
  select x.n::int, (x.l ->> 'variant_id')::uuid, (x.l ->> 'qty')::numeric, null
    from jsonb_array_elements(p -> 'lines') with ordinality x(l, n);

  if exists (select 1 from pg_temp._adj a where a.qty is null or a.qty < 0 or a.qty > 99999999999 or a.qty <> round(a.qty, 3))
     or exists (select 1 from pg_temp._adj a group by a.variant_id having count(*) > 1) then
    raise exception 'Тоо буруу' using errcode = '22023', hint = 'stock.bad_qty';
  end if;
  if exists (select 1 from pg_temp._adj a
              left join public.product_variants v on v.id = a.variant_id and v.organization_id = p_org
              left join public.products pr on pr.id = v.product_id
             where v.id is null or pr.kind <> 'goods' or not pr.track_stock) then
    raise exception 'Бараа буруу' using errcode = '22023', hint = 'stock.bad_variant';
  end if;

  perform 1 from public.stock_balances sb join pg_temp._adj a on sb.branch_id = v_branch and sb.variant_id = a.variant_id
   for update of sb;
  update pg_temp._adj a set cur = sb.qty from public.stock_balances sb
   where sb.branch_id = v_branch and sb.variant_id = a.variant_id;

  insert into public.stock_movements (organization_id, branch_id, variant_id, movement_type, qty, business_date,
                                      occurred_at, source_type, source_id, source_line, created_by)
  select p_org, v_branch, a.variant_id, (case when a.cur is null then 'opening' else 'adjustment' end)::public.movement_type,
         a.qty - coalesce(a.cur, 0), v_bdate, v_now, 'manual', v_doc, a.line, v_uid
    from pg_temp._adj a where a.qty <> coalesce(a.cur, 0);
  get diagnostics v_n = row_count;

  insert into public.stock_balances as sb (organization_id, branch_id, variant_id, qty)
  select p_org, v_branch, a.variant_id, a.qty from pg_temp._adj a
  on conflict (branch_id, variant_id) do update set qty = excluded.qty, updated_at = now();

  if v_n > 0 then
    perform app.audit_event(p_org, v_branch, 'stock.adjust', 'stock_movements', v_doc::text,
      jsonb_build_object('lines', v_n, 'note', left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 200)));
  end if;
  return jsonb_build_object('id', v_doc, 'changed', v_n);
exception when invalid_text_representation then
  raise exception 'Утга буруу' using errcode = '22023', hint = 'stock.bad_qty';
end $$;
revoke all on function public.adjust_stock(uuid, jsonb) from public, anon;
grant execute on function public.adjust_stock(uuid, jsonb) to authenticated;
