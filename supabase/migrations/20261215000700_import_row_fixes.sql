-- 1.5 нэмэлт: импортын алдаатай мөрийг урьдчилан харах дэлгэц дээр шууд засах.
--   • Мөрийг засах: хөтөч шинэ утгыг ижил задлагчаар (packages/shared/src/import.ts) хэвшүүлээд илгээнэ.
--   • Олдоогүй салбар, нэгж, барааг нэг сонголтоор ижил утгатай бүх мөрт солих.
--   • Алдаатай мөрийг алгасах, буцааж оруулах.
-- Засвар бүр зөвхөн хамаарах мөрүүдийг «шалгаагүй» болгоод багцыг дахин шалгах төлөвт (parsing) оруулна;
-- import_validate өмнөх шигээ хэсэгчлэн ажиллаж, зөвхөн шалгаагүй мөрийг дахин шалгана (ачаалал бага).
-- Хөтөчөөс 1 дуудлагаар (≤ 200 мөр) хадгална; файлыг дахин илгээхгүй.

alter table public.import_batches
  add column if not exists skipped_rows int not null default 0;

-- Багцын төрөл бүрийн талбарууд (хөтөчийн IMPORT_FIELDS-тэй ижил).
create or replace function app.import_fields(p_entity text) returns text[]
language sql immutable parallel safe set search_path = '' as $$
  select case p_entity
    when 'products' then array['name', 'sku', 'barcode', 'category', 'brand', 'unit', 'price', 'vat']
    when 'stock'    then array['branch', 'sku', 'barcode', 'qty']
    when 'sales'    then array['receipt', 'sold_at', 'branch', 'sku', 'barcode', 'qty', 'price', 'discount', 'payment']
    else array[]::text[]
  end;
$$;
revoke all on function app.import_fields(text) from public, anon, authenticated;

-- Зөвхөн тухайн төрлийн талбарын текст утгыг үлдээнэ (шалгалтын дундын түлхүүрүүд — branch_id, variant_id,
-- current гэх мэтийг хасна; дахин шалгахад хуучин утга үлдэхгүй).
create or replace function app.import_keep(p_entity text, p jsonb) returns jsonb
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
    from jsonb_each(coalesce(p, '{}'::jsonb)) e
   where e.key = any (app.import_fields(p_entity)) and jsonb_typeof(e.value) = 'string'
     and length(e.value #>> '{}') between 1 and 200;
$$;
revoke all on function app.import_keep(text, jsonb) from public, anon, authenticated;

-- Сервер дахин тооцоолж чадах алдаанууд (хөтөчийн хэлбэрийн алдаа биш). Зөвхөн эдгээрээс бүрдсэн алдаатай
-- мөрийг дахин шалгахад аюулгүй: хөтөчийн алдаатай мөрийн утга normalized-д байхгүй тул дахин шалгавал
-- алдаа нь «алга болж» буруу өгөгдөл орох эрсдэлтэй.
create or replace function app.import_recheckable(p_errors jsonb) returns boolean
language sql immutable parallel safe set search_path = '' as $$
  select coalesce(jsonb_typeof(p_errors) = 'array' and jsonb_array_length(p_errors) > 0
           and not exists (select 1 from jsonb_array_elements(p_errors) e
                            where e ->> 'code' not in ('dup_in_file', 'barcode_taken', 'unknown_unit', 'unknown_branch',
                                                      'unknown_product', 'not_stock_item', 'discount_too_big',
                                                      'receipt_mismatch', 'receipt_has_error', 'price_forbidden')), false);
$$;
revoke all on function app.import_recheckable(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Засвар. p = {
--   rows:    [{row_no, raw:{…}, normalized:{…}}]   ≤ 200 — мөрийг бүтнээр нь солино (хөтөч задалсан)
--   replace: {field: 'branch'|'unit'|'sku', from, to} — олдоогүй утгыг ижил утгатай бүх алдаатай мөрт солино
--   skip:    [row_no] ≤ 1000 — алдаатай мөрийг алгасна (батлахгүй)
--   unskip:  [row_no] ≤ 1000 — алгассан мөрийг буцааж алдаатай болгоно (дахин шалгана)
-- } → {changed, status:'parsing'}. Дараа нь хөтөч import_validate-ийг дуудна.
-- ---------------------------------------------------------------------
create or replace function public.import_fix_rows(p_batch uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b         public.import_batches;
  v_fields  text[];
  v_rows    jsonb := coalesce(p -> 'rows', '[]'::jsonb);
  v_skip    jsonb := coalesce(p -> 'skip', '[]'::jsonb);
  v_unskip  jsonb := coalesce(p -> 'unskip', '[]'::jsonb);
  v_rep     jsonb := p -> 'replace';
  v_field   text;
  v_code    text;
  v_from    text;
  v_to      text;
  v_n       int := 0;
  v_k       int;
begin
  b := app.import_batch_for(p_batch);
  if b.status <> 'validated' then
    raise exception 'Багц засах төлөвт биш' using errcode = '22023', hint = 'import.bad_state';
  end if;
  if jsonb_typeof(v_rows) <> 'array' or jsonb_typeof(v_skip) <> 'array' or jsonb_typeof(v_unskip) <> 'array'
     or jsonb_array_length(v_rows) > 200 or jsonb_array_length(v_skip) > 1000 or jsonb_array_length(v_unskip) > 1000
     or (v_rep is not null and jsonb_typeof(v_rep) <> 'object') then
    raise exception 'Засвар буруу' using errcode = '22023', hint = 'import.bad_fix';
  end if;
  v_fields := app.import_fields(b.entity::text);

  -- Хамаарах мөрүүд (баримтын дугаарыг засварын өмнө ба дараа хоёуланг нь тэмдэглэнэ).
  create temp table if not exists _fix (row_id bigint primary key, receipt_old text) on commit drop;
  truncate pg_temp._fix;

  -- 1. Мөрийг бүтнээр нь солих (зөвхөн алдаатай, батлагдаагүй мөр).
  if jsonb_array_length(v_rows) > 0 then
    if exists (select 1 from jsonb_array_elements(v_rows) x
                where jsonb_typeof(x -> 'row_no') <> 'number' or jsonb_typeof(x -> 'normalized') <> 'object'
                   or app.import_keep(b.entity::text, x -> 'normalized') = '{}'::jsonb) then
      raise exception 'Засвар буруу' using errcode = '22023', hint = 'import.bad_fix';
    end if;
    with x as (
      select distinct on ((v ->> 'row_no')::int) (v ->> 'row_no')::int as row_no, v
        from jsonb_array_elements(v_rows) v
    ), old as (
      select r.id, r.normalized ->> 'receipt' as receipt_old, x.v
        from public.import_rows r join x on x.row_no = r.row_no
       where r.batch_id = b.id and r.status = 'error' and r.committed_at is null
    ), upd as (
      update public.import_rows r set
             normalized = app.import_keep(b.entity::text, old.v -> 'normalized'),
             raw = app.import_keep(b.entity::text, coalesce(old.v -> 'raw', old.v -> 'normalized')),
             status = null, errors = null
        from old where r.id = old.id
      returning r.id, old.receipt_old
    )
    insert into pg_temp._fix select id, receipt_old from upd on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;

  -- 2. Олдоогүй утгыг солих: салбар, нэгж (тухайн утгаар), бараа (SKU, эсвэл SKU-гүй бол бар кодоор).
  if v_rep is not null then
    v_field := v_rep ->> 'field';
    v_from := btrim(v_rep ->> 'from');
    v_to := btrim(v_rep ->> 'to');
    v_code := case v_field when 'branch' then 'unknown_branch' when 'unit' then 'unknown_unit'
                           when 'sku' then 'unknown_product' end;
    if v_code is null or not (v_field = any (v_fields)) or coalesce(v_from, '') = ''
       or coalesce(v_to, '') = '' or length(v_to) > 120 then
      raise exception 'Засвар буруу' using errcode = '22023', hint = 'import.bad_fix';
    end if;
    if v_field = 'sku' then v_to := upper(v_to); end if;
    with tgt as (
      select r.id,
             (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(r.errors) e
               where e ->> 'field' <> v_field) as rest
        from public.import_rows r
       where r.batch_id = b.id and r.status = 'error' and r.committed_at is null
         and r.errors @> jsonb_build_array(jsonb_build_object('field', v_field, 'code', v_code))
         and case when v_field = 'sku'
                  then coalesce(upper(r.normalized ->> 'sku'), r.normalized ->> 'barcode') = v_from
                       or coalesce(upper(r.normalized ->> 'sku'), r.normalized ->> 'barcode') = upper(v_from)
                  else lower(btrim(r.normalized ->> v_field)) = lower(v_from) end
    ), upd as (
      update public.import_rows r set
             normalized = case when v_field = 'sku'
                               then (r.normalized - 'sku' - 'barcode') || jsonb_build_object('sku', v_to)
                               else r.normalized || jsonb_build_object(v_field, v_to) end,
             raw = case when v_field = 'sku'
                        then (r.raw - 'sku' - 'barcode') || jsonb_build_object('sku', v_to)
                        else r.raw || jsonb_build_object(v_field, v_to) end,
             status = case when tgt.rest = '[]'::jsonb then null else r.status end,
             errors = case when tgt.rest = '[]'::jsonb then null else tgt.rest end
        from tgt where r.id = tgt.id
      returning r.id, r.status, r.normalized ->> 'receipt' as receipt
    )
    insert into pg_temp._fix select id, receipt from upd where status is null on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;

  -- 3. Алгасах / буцааж оруулах. Алдааг хадгална (хөтөчийн алдаа алдагдахгүй).
  if jsonb_array_length(v_skip) > 0 then
    with upd as (
      update public.import_rows r set status = 'skipped'
       where r.batch_id = b.id and r.status = 'error' and r.committed_at is null
         and r.row_no in (select (x #>> '{}')::int from jsonb_array_elements(v_skip) x where jsonb_typeof(x) = 'number')
      returning r.id, r.normalized ->> 'receipt' as receipt
    )
    insert into pg_temp._fix select id, receipt from upd on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;
  if jsonb_array_length(v_unskip) > 0 then
    with upd as (
      update public.import_rows r set status = 'error'
       where r.batch_id = b.id and r.status = 'skipped' and r.committed_at is null
         and r.row_no in (select (x #>> '{}')::int from jsonb_array_elements(v_unskip) x where jsonb_typeof(x) = 'number')
      returning r.id, r.normalized ->> 'receipt' as receipt
    )
    insert into pg_temp._fix select id, receipt from upd on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;

  if v_n = 0 then
    return jsonb_build_object('changed', 0, 'status', b.status);
  end if;

  -- 4. Дахин шалгах мөрүүд: засагдсан мөр + файл доторх давхардлын алдаатай мөрүүд (хос нь өөрчлөгдсөн байж болно);
  -- борлуулалтад засагдсан мөрийн баримтын бүх мөр (баримт бүтнээрээ орох/үл орох шийдвэр өөрчлөгдөнө).
  update public.import_rows r set
         normalized = app.import_keep(b.entity::text, r.normalized), status = null, errors = null
   where r.batch_id = b.id and r.committed_at is null
     and (
       (r.id in (select f.row_id from pg_temp._fix f) and (r.status is null or app.import_recheckable(r.errors)))
       or (b.entity <> 'sales' and r.status = 'error' and app.import_recheckable(r.errors)
           and r.errors @> '[{"code":"dup_in_file"}]'::jsonb)
       or (b.entity = 'sales'
           and btrim(r.normalized ->> 'receipt') in (
                 select btrim(f.receipt_old) from pg_temp._fix f where f.receipt_old is not null
                 union
                 select btrim(x.normalized ->> 'receipt') from public.import_rows x
                  where x.id in (select f.row_id from pg_temp._fix f) and x.normalized ? 'receipt')
           and (r.status in ('new', 'update', 'unchanged') or (r.status = 'error' and app.import_recheckable(r.errors))))
     );

  update public.import_batches set status = 'parsing', checked_upto = 0 where id = b.id;
  return jsonb_build_object('changed', v_n, 'status', 'parsing');
end $$;
revoke all on function public.import_fix_rows(uuid, jsonb) from public, anon;
grant execute on function public.import_fix_rows(uuid, jsonb) to authenticated;

-- Олдоогүй утгууд (салбар, нэгж, бараа) мөрийн тоотой: «S02 — 5 мөр». ≤ 50 утга. Хөтөч нэг удаа уншина.
create or replace function public.import_unknown_values(p_batch uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.import_batches;
begin
  b := app.import_batch_for(p_batch, false);
  return coalesce((
    select jsonb_agg(jsonb_build_object('field', t.field, 'value', t.value, 'count', t.n) order by t.n desc, t.value)
      from (
        select e ->> 'field' as field,
               case when e ->> 'field' = 'sku' then coalesce(upper(r.normalized ->> 'sku'), r.normalized ->> 'barcode')
                    else btrim(r.normalized ->> (e ->> 'field')) end as value,
               count(*)::int as n
          from public.import_rows r, jsonb_array_elements(r.errors) e
         where r.batch_id = b.id and r.status = 'error'
           and e ->> 'code' in ('unknown_branch', 'unknown_unit', 'unknown_product')
         group by 1, 2
         order by 3 desc
         limit 50) t
     where t.value is not null), '[]'::jsonb);
end $$;
revoke all on function public.import_unknown_values(uuid) from public, anon;
grant execute on function public.import_unknown_values(uuid) to authenticated;

-- import_validate: алгассан мөрийн тоог хадгална (бусад нь өмнөхтэй ижил).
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
         count(*) filter (where status = 'unchanged') as n_same, count(*) filter (where status = 'error') as n_err,
         count(*) filter (where status = 'skipped') as n_skip
    into v_counts from public.import_rows where batch_id = b.id;
  update public.import_batches set status = 'validated', new_rows = v_counts.n_new, updated_rows = v_counts.n_upd,
         unchanged_rows = v_counts.n_same, error_rows = v_counts.n_err, skipped_rows = v_counts.n_skip
   where id = b.id;
  return jsonb_build_object('done', true, 'new', v_counts.n_new, 'update', v_counts.n_upd,
                            'unchanged', v_counts.n_same, 'error', v_counts.n_err);
end $$;
revoke all on function public.import_validate(uuid, int) from public, anon;
grant execute on function public.import_validate(uuid, int) to authenticated;
