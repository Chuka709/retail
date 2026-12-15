-- =====================================================================
-- 1.6 Үлдэгдэл: орлого, зарлага, тооллого, доод хэмжээ, жагсаалт, өдрийн үлдэгдэл
-- =====================================================================
-- Бүх бичилт security definer RPC-ээр (RLS ангилал C). Уншилт invoker функцээр — RLS салбарын хүрээг хамгаална.
-- Хөдөлгөөний журнал (stock_movements) нэг эх сурвалж: аль ч өдрийн үлдэгдэл = одоогийн − тэр өдрөөс хойших хөдөлгөөн.
-- Өртөг (unit_cost, avg_cost) хэзээ ч буцаахгүй — зөвхөн тайлангийн RPC (reports.finance.view).
-- Үнэгүй багц: жагсаалт 50 мөр, count(*) оронд limit+1, нэг дуудлагад 200 мөр хүртэл бичнэ.

-- ---------------------------------------------------------------------
-- 21.1 Орлого, зарлагын баримт (толгой). Мөрүүд нь stock_movements (source_type = kind, source_id = id).
-- ---------------------------------------------------------------------
create table public.stock_documents (
  id               uuid primary key,
  organization_id  uuid not null references public.organizations(id),
  branch_id        uuid not null,
  kind             text not null check (kind in ('receipt', 'issue')),
  reason           text check (reason in ('damaged', 'expired', 'internal_use', 'lost', 'supplier_return', 'other')),
  supplier         text check (length(supplier) <= 120),
  reference        text check (length(reference) <= 60),      -- нийлүүлэгчийн падаан, дотоод дугаар
  note             text check (length(note) <= 200),
  business_date    date not null,
  line_count       int not null check (line_count > 0),
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  check ((kind = 'issue') = (reason is not null))
);
create index on public.stock_documents (branch_id, created_at desc);
alter table public.stock_documents enable row level security;
create policy stock_documents_read on public.stock_documents for select to authenticated
  using (organization_id = any ((select app.org_ids())::uuid[])
         and branch_id = any ((select app.branch_ids())::uuid[]));
revoke all on public.stock_documents from anon;
revoke insert, update, delete, truncate on public.stock_documents from authenticated;

-- Нэг салбарт нэг л нээлттэй тооллого.
create unique index stocktakes_one_open on public.stocktakes (branch_id) where status in ('draft', 'counting', 'review');
create index on public.stocktakes (branch_id, created_at desc);
alter table public.stocktakes add column note text check (length(note) <= 200);
revoke insert, update, delete, truncate on public.stocktakes, public.stocktake_lines, public.branch_variant_settings
  from authenticated, anon;

-- ---------------------------------------------------------------------
-- 21.2 Дотоод: мөрийг шалгах (үлдэгдэл хөтөлдөг бараа, тоо > 0 эсвэл ≥ 0)
-- ---------------------------------------------------------------------
create or replace function app.stock_check_variants(p_org uuid, p_ids uuid[]) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from unnest(p_ids) x(id)
              left join public.product_variants v on v.id = x.id and v.organization_id = p_org and v.archived_at is null
              left join public.products pr on pr.id = v.product_id
             where v.id is null or pr.kind <> 'goods' or not pr.track_stock or pr.archived_at is not null) then
    raise exception 'Бараа буруу' using errcode = '22023', hint = 'stock.bad_variant';
  end if;
end $$;
revoke all on function app.stock_check_variants(uuid, uuid[]) from public, anon, authenticated;

create or replace function app.stock_business_date(p_org uuid, p_date text) returns date
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date;
  v_d     date;
begin
  select (clock_timestamp() at time zone o.timezone)::date into v_today from public.organizations o where o.id = p_org;
  if nullif(p_date, '') is null then return v_today; end if;
  begin
    v_d := p_date::date;
  exception when others then
    raise exception 'Огноо буруу' using errcode = '22023', hint = 'stock.bad_date';
  end;
  if v_d > v_today or v_d < v_today - 366 then
    raise exception 'Огноо буруу' using errcode = '22023', hint = 'stock.bad_date';
  end if;
  return v_d;
end $$;
revoke all on function app.stock_business_date(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 21.3 Орлого / зарлага. Эрх: тухайн салбарт stock.adjust.
-- p = {id? (давтан илгээхэд давхардахгүй), kind: receipt|issue, branch_id, business_date?, reason? (issue),
--      supplier?, reference?, note?, lines:[{variant_id, qty > 0, unit_cost? (receipt)}]}
-- Орлого: жигнэсэн дундаж өртгийг шинэчилнэ (өртөг өгсөн бол). Зарлага: үлдэгдлээс их гаргахгүй.
-- ---------------------------------------------------------------------
create or replace function public.post_stock_document(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_id     uuid;
  v_kind   text := p ->> 'kind';
  v_branch uuid;
  v_reason text := nullif(p ->> 'reason', '');
  v_bdate  date;
  v_now    timestamptz := clock_timestamp();
  v_n      int;
  v_short  jsonb;
begin
  if v_uid is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  v_id := coalesce(nullif(p ->> 'id', '')::uuid, app.uuid_v7());
  v_branch := nullif(p ->> 'branch_id', '')::uuid;
  if v_kind is null or v_kind not in ('receipt', 'issue') then
    raise exception 'Төрөл буруу' using errcode = '22023', hint = 'stock.bad_kind';
  end if;
  if v_branch is null or not exists (select 1 from public.branches b where b.id = v_branch and b.organization_id = p_org
                                                                       and b.archived_at is null) then
    raise exception 'Салбар олдсонгүй' using errcode = '22023', hint = 'stock.bad_branch';
  end if;
  if not app.has_permission(p_org, 'stock.adjust', v_branch) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  -- Давтан илгээлт (сүлжээ тасарсан, хоёр дарсан): өмнөхийг нь буцаана.
  if exists (select 1 from public.stock_documents d where d.id = v_id) then
    if not exists (select 1 from public.stock_documents d where d.id = v_id and d.organization_id = p_org) then
      raise exception 'Буруу хүсэлт' using errcode = '22023', hint = 'stock.bad_lines';
    end if;
    return jsonb_build_object('id', v_id, 'duplicate', true,
      'lines', (select d.line_count from public.stock_documents d where d.id = v_id));
  end if;
  if v_kind = 'issue' and (v_reason is null or v_reason not in ('damaged', 'expired', 'internal_use', 'lost', 'supplier_return', 'other')) then
    raise exception 'Шалтгаан буруу' using errcode = '22023', hint = 'stock.bad_reason';
  end if;
  if v_kind = 'receipt' then v_reason := null; end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') not between 1 and 200 then
    raise exception 'Мөр 1–200' using errcode = '22023', hint = 'stock.bad_lines';
  end if;
  v_bdate := app.stock_business_date(p_org, p ->> 'business_date');

  create temp table if not exists _sd (line int, variant_id uuid, qty numeric, cost numeric, cur numeric, avg numeric)
    on commit drop;
  truncate pg_temp._sd;
  insert into pg_temp._sd
  select x.n::int, (x.l ->> 'variant_id')::uuid, (x.l ->> 'qty')::numeric,
         case when v_kind = 'receipt' then nullif(x.l ->> 'unit_cost', '')::numeric end, null, null
    from jsonb_array_elements(p -> 'lines') with ordinality x(l, n);

  if exists (select 1 from pg_temp._sd s where s.qty is null or s.qty <= 0 or s.qty > 99999999999 or s.qty <> round(s.qty, 3))
     or exists (select 1 from pg_temp._sd s group by s.variant_id having count(*) > 1) then
    raise exception 'Тоо буруу' using errcode = '22023', hint = 'stock.bad_qty';
  end if;
  if exists (select 1 from pg_temp._sd s where s.cost is not null and (s.cost < 0 or s.cost > 999999999999 or s.cost <> round(s.cost, 2))) then
    raise exception 'Өртөг буруу' using errcode = '22023', hint = 'stock.bad_cost';
  end if;
  perform app.stock_check_variants(p_org, array(select s.variant_id from pg_temp._sd s));

  -- Мөрүүдийг түгжинэ (зэрэг борлуулалт, засвартай дараалуулна).
  perform 1 from public.stock_balances sb join pg_temp._sd s on sb.branch_id = v_branch and sb.variant_id = s.variant_id
   order by sb.variant_id for update of sb;
  update pg_temp._sd s set cur = sb.qty, avg = sb.avg_cost from public.stock_balances sb
   where sb.branch_id = v_branch and sb.variant_id = s.variant_id;

  if v_kind = 'issue' then
    select jsonb_agg(jsonb_build_object('variant_id', s.variant_id, 'available', coalesce(s.cur, 0)) order by s.line)
      into v_short from pg_temp._sd s where coalesce(s.cur, 0) < s.qty;
    if v_short is not null then
      raise exception 'Үлдэгдэл хүрэлцэхгүй' using errcode = 'P0003', hint = 'stock.insufficient', detail = v_short::text;
    end if;
  end if;

  insert into public.stock_documents (id, organization_id, branch_id, kind, reason, supplier, reference, note,
                                      business_date, line_count, created_by)
  values (v_id, p_org, v_branch, v_kind, v_reason,
          case when v_kind = 'receipt' then left(nullif(btrim(coalesce(p ->> 'supplier', '')), ''), 120) end,
          left(nullif(btrim(coalesce(p ->> 'reference', '')), ''), 60),
          left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 200),
          v_bdate, (select count(*) from pg_temp._sd), v_uid);

  insert into public.stock_movements (organization_id, branch_id, variant_id, movement_type, qty, unit_cost, business_date,
                                      occurred_at, source_type, source_id, source_line, created_by)
  select p_org, v_branch, s.variant_id,
         (case when v_kind = 'receipt' then 'receipt' else 'adjustment' end)::public.movement_type,
         case when v_kind = 'receipt' then s.qty else -s.qty end,
         case when v_kind = 'receipt' then s.cost else s.avg end,
         v_bdate, v_now, v_kind, v_id, s.line, v_uid
    from pg_temp._sd s;
  get diagnostics v_n = row_count;

  -- Жигнэсэн дундаж өртөг: сөрөг үлдэгдлийг 0 гэж үзнэ (ADR-005).
  insert into public.stock_balances as sb (organization_id, branch_id, variant_id, qty, avg_cost)
  select p_org, v_branch, s.variant_id,
         case when v_kind = 'receipt' then s.qty else -s.qty end,
         case when v_kind = 'receipt' then coalesce(s.cost, 0) else 0 end
    from pg_temp._sd s
  on conflict (branch_id, variant_id) do update
    set qty = sb.qty + excluded.qty,
        avg_cost = case
          when v_kind = 'receipt' and (select s.cost from pg_temp._sd s where s.variant_id = sb.variant_id) is not null
          then round((greatest(sb.qty, 0) * sb.avg_cost + excluded.qty * excluded.avg_cost)
                     / nullif(greatest(sb.qty, 0) + excluded.qty, 0), 4)
          else sb.avg_cost end,
        updated_at = now();

  perform app.audit_event(p_org, v_branch, 'stock.' || v_kind, 'stock_documents', v_id::text,
    jsonb_build_object('lines', v_n, 'reason', v_reason, 'business_date', v_bdate));
  return jsonb_build_object('id', v_id, 'lines', v_n);
exception when invalid_text_representation then
  raise exception 'Утга буруу' using errcode = '22023', hint = 'stock.bad_qty';
end $$;
revoke all on function public.post_stock_document(uuid, jsonb) from public, anon;
grant execute on function public.post_stock_document(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 21.4 Доод хэмжээ. Эрх: stock.settings.
-- p = {variant_id, branch_id | all_branches: true, min_qty: number|null, reorder_qty?: number|null}
-- all_branches: хэрэглэгч stock.settings эрхтэй бүх идэвхтэй салбарт.
-- ---------------------------------------------------------------------
create or replace function public.set_stock_min(p_org uuid, p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_variant uuid;
  v_branch  uuid;
  v_all     boolean := coalesce(p ->> 'all_branches', '') = 'true';
  v_min     numeric;
  v_reorder numeric;
  v_ids     uuid[];
  v_n       int;
begin
  if v_uid is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  v_variant := nullif(p ->> 'variant_id', '')::uuid;
  v_branch  := nullif(p ->> 'branch_id', '')::uuid;
  v_min     := nullif(p ->> 'min_qty', '')::numeric;
  v_reorder := nullif(p ->> 'reorder_qty', '')::numeric;
  if v_min is not null and (v_min < 0 or v_min > 99999999999 or v_min <> round(v_min, 3))
     or v_reorder is not null and (v_reorder <= 0 or v_reorder > 99999999999 or v_reorder <> round(v_reorder, 3)) then
    raise exception 'Тоо буруу' using errcode = '22023', hint = 'stock.bad_qty';
  end if;
  perform app.stock_check_variants(p_org, array[v_variant]);

  select array_agg(b.id) into v_ids from public.branches b
   where b.organization_id = p_org and b.archived_at is null
     and (case when v_all then true else b.id = v_branch end)
     and app.has_permission(p_org, 'stock.settings', b.id);
  if v_ids is null then
    if not v_all and not exists (select 1 from public.branches b where b.id = v_branch and b.organization_id = p_org) then
      raise exception 'Салбар олдсонгүй' using errcode = '22023', hint = 'stock.bad_branch';
    end if;
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;

  insert into public.branch_variant_settings as s (organization_id, branch_id, variant_id, min_qty, reorder_qty)
  select p_org, x.id, v_variant, v_min, v_reorder from unnest(v_ids) x(id)
  on conflict (branch_id, variant_id) do update
    set min_qty = excluded.min_qty, reorder_qty = excluded.reorder_qty
  where s.min_qty is distinct from excluded.min_qty or s.reorder_qty is distinct from excluded.reorder_qty;
  get diagnostics v_n = row_count;
  return v_n;
exception when invalid_text_representation then
  raise exception 'Утга буруу' using errcode = '22023', hint = 'stock.bad_qty';
end $$;
revoke all on function public.set_stock_min(uuid, jsonb) from public, anon;
grant execute on function public.set_stock_min(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 21.5 Тооллого (энгийн): эхлүүлэх → тоолох (хэсэгчлэн, олон хүн) → батлах | цуцлах.
-- Тоолсон мөр бүрт системийн үлдэгдлийг ТЭР агшинд хадгална (system_qty). Батлахад зөрүү = тоолсон − system_qty,
-- одоогийн үлдэгдэл дээр нэмнэ: тоолсны дараах борлуулалт алдагдахгүй. Тоолоогүй бараа өөрчлөгдөхгүй.
-- Эрх: эхлүүлэх, тоолох, цуцлах — stock.count; батлах — stock.adjust (тоологч ба баталгаажуулагч тусдаа байж болно).
-- ---------------------------------------------------------------------
create or replace function app.stocktake_for(p_org uuid, p_id uuid, p_perm text) returns public.stocktakes
language plpgsql security definer set search_path = '' as $$
declare
  v public.stocktakes;
begin
  if (select auth.uid()) is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  select * into v from public.stocktakes s where s.id = p_id and s.organization_id = p_org for update;
  if v.id is null then raise exception 'Тооллого олдсонгүй' using errcode = '22023', hint = 'stocktake.not_found'; end if;
  if not app.has_permission(p_org, p_perm, v.branch_id) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  if v.status <> 'counting' then
    raise exception 'Тооллого хаагдсан' using errcode = '22023', hint = 'stocktake.closed';
  end if;
  return v;
end $$;
revoke all on function app.stocktake_for(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.stocktake_start(p_org uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_branch uuid;
  v_cat    uuid;
  v_id     uuid := app.uuid_v7();
begin
  if v_uid is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  v_branch := nullif(p ->> 'branch_id', '')::uuid;
  v_cat    := nullif(p ->> 'category_id', '')::uuid;
  if v_branch is null or not exists (select 1 from public.branches b where b.id = v_branch and b.organization_id = p_org
                                                                       and b.archived_at is null) then
    raise exception 'Салбар олдсонгүй' using errcode = '22023', hint = 'stock.bad_branch';
  end if;
  if not app.has_permission(p_org, 'stock.count', v_branch) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  if v_cat is not null and not exists (select 1 from public.categories c where c.id = v_cat and c.organization_id = p_org) then
    raise exception 'Ангилал буруу' using errcode = '22023', hint = 'catalog.bad_category';
  end if;
  begin
    insert into public.stocktakes (id, organization_id, branch_id, status, scope, started_at, created_by, note)
    values (v_id, p_org, v_branch, 'counting',
            case when v_cat is null then '{}'::jsonb else jsonb_build_object('category_id', v_cat) end,
            now(), v_uid, left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 200));
  exception when unique_violation then
    raise exception 'Нээлттэй тооллого бий' using errcode = '23505', hint = 'stocktake.already_open';
  end;
  return v_id;
exception when invalid_text_representation then
  raise exception 'Утга буруу' using errcode = '22023', hint = 'stock.bad_branch';
end $$;
revoke all on function public.stocktake_start(uuid, jsonb) from public, anon;
grant execute on function public.stocktake_start(uuid, jsonb) to authenticated;

-- p = {stocktake_id, lines:[{variant_id, counted_qty: number|null}]}; null = мөрийг хасах. 200 хүртэл.
create or replace function public.stocktake_count(p_org uuid, p jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v   public.stocktakes;
  v_n int;
begin
  v := app.stocktake_for(p_org, nullif(p ->> 'stocktake_id', '')::uuid, 'stock.count');
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') not between 1 and 200 then
    raise exception 'Мөр 1–200' using errcode = '22023', hint = 'stock.bad_lines';
  end if;
  create temp table if not exists _stc (variant_id uuid, qty numeric) on commit drop;
  truncate pg_temp._stc;
  insert into pg_temp._stc select (x ->> 'variant_id')::uuid, nullif(x ->> 'counted_qty', '')::numeric
    from jsonb_array_elements(p -> 'lines') x;
  if exists (select 1 from pg_temp._stc s where s.qty < 0 or s.qty > 99999999999 or s.qty <> round(s.qty, 3))
     or exists (select 1 from pg_temp._stc s group by s.variant_id having count(*) > 1) then
    raise exception 'Тоо буруу' using errcode = '22023', hint = 'stock.bad_qty';
  end if;
  perform app.stock_check_variants(p_org, array(select s.variant_id from pg_temp._stc s));

  delete from public.stocktake_lines l using pg_temp._stc s
   where l.stocktake_id = v.id and l.variant_id = s.variant_id and s.qty is null;
  insert into public.stocktake_lines as l (organization_id, stocktake_id, variant_id, system_qty, counted_qty, counted_by, counted_at)
  select p_org, v.id, s.variant_id,
         (select sb.qty from public.stock_balances sb where sb.branch_id = v.branch_id and sb.variant_id = s.variant_id),
         s.qty, (select auth.uid()), now()
    from pg_temp._stc s where s.qty is not null
  on conflict (stocktake_id, variant_id) do update
    set system_qty = excluded.system_qty, counted_qty = excluded.counted_qty,
        counted_by = excluded.counted_by, counted_at = excluded.counted_at;
  get diagnostics v_n = row_count;
  return v_n;
exception when invalid_text_representation then
  raise exception 'Утга буруу' using errcode = '22023', hint = 'stock.bad_qty';
end $$;
revoke all on function public.stocktake_count(uuid, jsonb) from public, anon;
grant execute on function public.stocktake_count(uuid, jsonb) to authenticated;

create or replace function public.stocktake_post(p_org uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v       public.stocktakes;
  v_bdate date;
  v_now   timestamptz := clock_timestamp();
  v_n     int;
begin
  v := app.stocktake_for(p_org, p_id, 'stock.adjust');
  if not exists (select 1 from public.stocktake_lines l where l.stocktake_id = v.id) then
    raise exception 'Тоолсон бараа алга' using errcode = '22023', hint = 'stocktake.empty';
  end if;
  select (v_now at time zone o.timezone)::date into v_bdate from public.organizations o where o.id = p_org;

  perform 1 from public.stock_balances sb join public.stocktake_lines l on l.variant_id = sb.variant_id
   where l.stocktake_id = v.id and sb.branch_id = v.branch_id order by sb.variant_id for update of sb;

  insert into public.stock_movements (organization_id, branch_id, variant_id, movement_type, qty, business_date,
                                      occurred_at, source_type, source_id, source_line, created_by)
  select p_org, v.branch_id, l.variant_id, 'stocktake', l.counted_qty - coalesce(l.system_qty, 0), v_bdate, v_now,
         'stocktake', v.id, 0, (select auth.uid())
    from public.stocktake_lines l
   where l.stocktake_id = v.id and l.counted_qty <> coalesce(l.system_qty, 0);
  get diagnostics v_n = row_count;

  insert into public.stock_balances as sb (organization_id, branch_id, variant_id, qty)
  select p_org, v.branch_id, l.variant_id, l.counted_qty - coalesce(l.system_qty, 0)
    from public.stocktake_lines l where l.stocktake_id = v.id
  on conflict (branch_id, variant_id) do update set qty = sb.qty + excluded.qty, updated_at = now();

  update public.stocktakes set status = 'posted', posted_at = now() where id = v.id;
  return jsonb_build_object('id', v.id, 'changed', v_n,
    'counted', (select count(*) from public.stocktake_lines l where l.stocktake_id = v.id));
end $$;
revoke all on function public.stocktake_post(uuid, uuid) from public, anon;
grant execute on function public.stocktake_post(uuid, uuid) to authenticated;

create or replace function public.stocktake_cancel(p_org uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.stocktakes;
begin
  v := app.stocktake_for(p_org, p_id, 'stock.count');
  update public.stocktakes set status = 'cancelled' where id = v.id;
end $$;
revoke all on function public.stocktake_cancel(uuid, uuid) from public, anon;
grant execute on function public.stocktake_cancel(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 21.6 Уншилт (invoker, RLS). Өртөг буцаахгүй.
-- Төлөв: nodata (хөдөлгөөн огт ороогүй — 0-ээс ялгана), negative, out (= 0), low (≤ доод хэмжээ), ok.
-- ---------------------------------------------------------------------
create or replace function app.stock_status(p_qty numeric, p_min numeric) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case when p_qty is null then 'nodata'
              when p_qty < 0 then 'negative'
              when p_qty = 0 then 'out'
              when p_min is not null and p_qty <= p_min then 'low'
              else 'ok' end;
$$;
grant execute on function app.stock_status(numeric, numeric) to authenticated;

-- p = {branch_id, q?, status?: all|attention|low|out|negative|nodata, as_of?: date, limit? ≤100, offset?}
-- attention = low ∪ out ∪ negative (доод хэмжээ тавьсан эсвэл сөрөг/дууссан).
-- as_of: тэр өдрийн эцсийн үлдэгдэл = одоогийн − (business_date > as_of хөдөлгөөн).
create or replace function public.stock_list(p_org uuid, p jsonb default '{}') returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_branch uuid;
  v_raw    text := btrim(coalesce(p ->> 'q', ''));
  v_key    text := app.search_key(left(v_raw, 100));
  v_words  text[] := (select array_agg(w order by length(w) desc) from (
                        select distinct w from unnest(string_to_array(v_key, ' ')) w where w <> '' limit 5) s);
  v_status text := coalesce(nullif(p ->> 'status', ''), 'all');
  v_asof   date;
  v_limit  int := least(greatest(coalesce(nullif(p ->> 'limit', '')::int, 50), 1), 100);
  v_offset int := least(greatest(coalesce(nullif(p ->> 'offset', '')::int, 0), 0), 100000);
  v_today  date;
  v_rows   jsonb;
begin
  begin
    v_branch := nullif(p ->> 'branch_id', '')::uuid;
    v_asof   := nullif(p ->> 'as_of', '')::date;
  exception when others then
    raise exception 'Утга буруу' using errcode = '22023', hint = 'stock.bad_date';
  end;
  if v_branch is null or not app.has_permission(p_org, 'stock.view', v_branch) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  if v_status not in ('all', 'attention', 'low', 'out', 'negative', 'nodata') then v_status := 'all'; end if;
  select (clock_timestamp() at time zone o.timezone)::date into v_today from public.organizations o where o.id = p_org;
  if v_asof is not null and v_asof >= v_today then v_asof := null; end if;

  with hits as (
    select pr.id from public.products pr
     where pr.organization_id = p_org and v_words[1] is not null
       and pr.search_text like '%' || app.like_escape(v_words[1]) || '%'
       and pr.search_text like all (array(select '%' || app.like_escape(w) || '%' from unnest(v_words) w))
  ),
  later as (      -- as_of үед л уншина: тэр өдрөөс хойшхи хөдөлгөөний нийлбэр, тэр өдөр хүртэл хөдөлгөөн байсан эсэх
    select m.variant_id, sum(m.qty) filter (where m.business_date > v_asof) as after_qty,
           bool_or(m.business_date <= v_asof) as had
      from public.stock_movements m
     where v_asof is not null and m.branch_id = v_branch
     group by m.variant_id
  ),
  base as (
    select v.id as variant_id, v.sku, v.name as variant_name, pr.id as product_id, pr.name as product_name,
           u.code as unit, s.min_qty,
           case when v_asof is null then sb.qty
                when coalesce(l.had, false) then coalesce(sb.qty, 0) - coalesce(l.after_qty, 0) end as qty
      from public.product_variants v
      join public.products pr on pr.id = v.product_id
      join public.units u on u.id = pr.base_unit_id
      left join public.stock_balances sb on sb.branch_id = v_branch and sb.variant_id = v.id
      left join public.branch_variant_settings s on s.branch_id = v_branch and s.variant_id = v.id
      left join later l on l.variant_id = v.id
     where v.organization_id = p_org and v.archived_at is null and pr.archived_at is null
       and pr.kind = 'goods' and pr.track_stock
       and (v_raw = '' or pr.id in (select id from hits) or lower(v.sku) = lower(v_raw)
            or v.id in (select b.variant_id from public.barcodes b where b.organization_id = p_org and b.barcode = v_raw))
  ),
  page as (
    select b.*, app.stock_status(b.qty, b.min_qty) as status from base b
     where v_status = 'all'
        or (v_status = 'attention' and app.stock_status(b.qty, b.min_qty) in ('low', 'out', 'negative'))
        or app.stock_status(b.qty, b.min_qty) = v_status
     order by case when v_status = 'all' then null else b.qty end nulls last,
              b.product_name collate "mn-x-icu", b.sku, b.variant_id
     limit v_limit + 1 offset v_offset
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'variant_id', pg.variant_id, 'product_id', pg.product_id, 'product_name', pg.product_name,
           'variant_name', pg.variant_name, 'sku', pg.sku, 'unit', pg.unit, 'qty', pg.qty,
           'min_qty', pg.min_qty, 'status', pg.status)
         order by case when v_status = 'all' then null else pg.qty end nulls last,
                  pg.product_name collate "mn-x-icu", pg.sku, pg.variant_id), '[]'::jsonb)
    into v_rows from page pg;

  return jsonb_build_object(
    'items', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
               select x from jsonb_array_elements(v_rows) with ordinality t(x, n) where n <= v_limit) s),
    'has_more', jsonb_array_length(v_rows) > v_limit,
    'as_of', v_asof);
end $$;
revoke all on function public.stock_list(uuid, jsonb) from public, anon;
grant execute on function public.stock_list(uuid, jsonb) to authenticated;

-- Салбар бүрийн анхааруулгын тоо (хэрэглэгчид харагдах салбарууд). p_branch өгвөл зөвхөн тэр салбар.
create or replace function public.stock_alerts(p_org uuid, p_branch uuid default null) returns jsonb
language sql stable set search_path = '' as $$
  with vars as (
    select v.id from public.product_variants v join public.products pr on pr.id = v.product_id
     where v.organization_id = p_org and v.archived_at is null and pr.archived_at is null
       and pr.kind = 'goods' and pr.track_stock
  ),
  br as (
    select b.id, b.code, b.name from public.branches b
     where b.organization_id = p_org and b.archived_at is null and (p_branch is null or b.id = p_branch)
       and app.has_permission(p_org, 'stock.view', b.id)
  ),
  st as (
    select br.id as branch_id, app.stock_status(sb.qty, s.min_qty) as status
      from br
      join public.stock_balances sb on sb.branch_id = br.id
      join vars on vars.id = sb.variant_id
      left join public.branch_variant_settings s on s.branch_id = sb.branch_id and s.variant_id = sb.variant_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'branch_id', br.id, 'code', br.code, 'name', br.name,
           'tracked', (select count(*) from vars),
           'with_data', coalesce(c.with_data, 0), 'low', coalesce(c.low, 0),
           'out', coalesce(c.out_n, 0), 'negative', coalesce(c.neg, 0))
         order by br.code), '[]'::jsonb)
    from br
    left join (select st.branch_id, count(*) as with_data,
                      count(*) filter (where st.status = 'low') as low,
                      count(*) filter (where st.status = 'out') as out_n,
                      count(*) filter (where st.status = 'negative') as neg
                 from st group by st.branch_id) c on c.branch_id = br.id;
$$;
revoke all on function public.stock_alerts(uuid, uuid) from public, anon;
grant execute on function public.stock_alerts(uuid, uuid) to authenticated;

-- Нэг барааны (хувилбарын) бүх салбар дахь үлдэгдэл ба хөдөлгөөний түүх.
-- p = {variant_id, branch_id? (түүх), limit? ≤100, offset?}
create or replace function public.stock_variant(p_org uuid, p jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_var    uuid;
  v_branch uuid;
  v_limit  int := least(greatest(coalesce(nullif(p ->> 'limit', '')::int, 30), 1), 100);
  v_offset int := least(greatest(coalesce(nullif(p ->> 'offset', '')::int, 0), 0), 100000);
  v_head   jsonb;
  v_hist   jsonb := '[]'::jsonb;
  v_more   boolean := false;
  v_cur    numeric;
begin
  begin
    v_var    := nullif(p ->> 'variant_id', '')::uuid;
    v_branch := nullif(p ->> 'branch_id', '')::uuid;
  exception when others then
    raise exception 'Бараа олдсонгүй' using errcode = '22023', hint = 'stock.bad_variant';
  end;
  select jsonb_build_object('variant_id', v.id, 'product_id', pr.id, 'product_name', pr.name, 'variant_name', v.name,
                            'sku', v.sku, 'unit', u.code, 'track_stock', pr.track_stock and pr.kind = 'goods')
    into v_head
    from public.product_variants v join public.products pr on pr.id = v.product_id
    join public.units u on u.id = pr.base_unit_id
   where v.id = v_var and v.organization_id = p_org;
  if v_head is null then raise exception 'Бараа олдсонгүй' using errcode = '22023', hint = 'stock.bad_variant'; end if;

  if v_branch is not null then
    if not app.has_permission(p_org, 'stock.view', v_branch) then
      raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
    end if;
    select sb.qty into v_cur from public.stock_balances sb where sb.branch_id = v_branch and sb.variant_id = v_var;
    with m as (
      select m.id, m.movement_type, m.qty, m.business_date, m.occurred_at, m.source_type, m.source_id, m.created_by,
             coalesce(v_cur, 0) - coalesce(sum(m.qty) over (order by m.occurred_at desc, m.id desc
                                    rows between unbounded preceding and 1 preceding), 0) as balance_after
        from public.stock_movements m
       where m.branch_id = v_branch and m.variant_id = v_var
       order by m.occurred_at desc, m.id desc
       limit v_limit offset v_offset
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', m.id, 'type', m.movement_type, 'qty', m.qty, 'business_date', m.business_date,
             'occurred_at', m.occurred_at, 'source_type', m.source_type, 'source_id', m.source_id,
             'balance_after', m.balance_after, 'reason', d.reason, 'note', coalesce(d.note, st.note),
             'supplier', d.supplier, 'reference', d.reference, 'by', pf.full_name)
           order by m.occurred_at desc, m.id desc), '[]'::jsonb)
      into v_hist
      from m
      left join public.stock_documents d on d.id = m.source_id and m.source_type in ('receipt', 'issue')
      left join public.stocktakes st on st.id = m.source_id and m.source_type = 'stocktake'
      left join public.profiles pf on pf.id = m.created_by;
    v_more := exists (select 1 from public.stock_movements m where m.branch_id = v_branch and m.variant_id = v_var
                       order by m.occurred_at desc, m.id desc offset v_offset + v_limit limit 1);
  end if;

  return v_head || jsonb_build_object(
    'branches', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'branch_id', b.id, 'code', b.code, 'name', b.name, 'qty', sb.qty, 'min_qty', s.min_qty,
               'reorder_qty', s.reorder_qty, 'status', app.stock_status(sb.qty, s.min_qty),
               'can_settings', app.has_permission(p_org, 'stock.settings', b.id))
             order by b.code), '[]'::jsonb)
        from public.branches b
        left join public.stock_balances sb on sb.branch_id = b.id and sb.variant_id = v_var
        left join public.branch_variant_settings s on s.branch_id = b.id and s.variant_id = v_var
       where b.organization_id = p_org and b.archived_at is null
         and b.id = any ((select app.branch_ids())::uuid[])
         and app.has_permission(p_org, 'stock.view', b.id)),
    'history', v_hist, 'has_more', v_more);
end $$;
revoke all on function public.stock_variant(uuid, jsonb) from public, anon;
grant execute on function public.stock_variant(uuid, jsonb) to authenticated;

-- Тооллогын мөрүүд (бараа нэртэй). p = {stocktake_id, filter?: all|diff, limit? ≤200, offset?}
create or replace function public.stocktake_lines_list(p_org uuid, p jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_id     uuid;
  v_diff   boolean := coalesce(p ->> 'filter', '') = 'diff';
  v_limit  int := least(greatest(coalesce(nullif(p ->> 'limit', '')::int, 100), 1), 200);
  v_offset int := least(greatest(coalesce(nullif(p ->> 'offset', '')::int, 0), 0), 100000);
  v_rows   jsonb;
begin
  begin
    v_id := nullif(p ->> 'stocktake_id', '')::uuid;
  exception when others then
    raise exception 'Тооллого олдсонгүй' using errcode = '22023', hint = 'stocktake.not_found';
  end;
  if not exists (select 1 from public.stocktakes s where s.id = v_id and s.organization_id = p_org) then
    raise exception 'Тооллого олдсонгүй' using errcode = '22023', hint = 'stocktake.not_found';
  end if;
  select coalesce(jsonb_agg(x order by x ->> 'product_name' collate "mn-x-icu", x ->> 'sku'), '[]'::jsonb) into v_rows
    from (
      select jsonb_build_object('variant_id', l.variant_id, 'product_name', pr.name, 'variant_name', v.name,
               'sku', v.sku, 'unit', u.code, 'system_qty', l.system_qty, 'counted_qty', l.counted_qty,
               'diff', l.counted_qty - coalesce(l.system_qty, 0), 'counted_at', l.counted_at) as x
        from public.stocktake_lines l
        join public.product_variants v on v.id = l.variant_id
        join public.products pr on pr.id = v.product_id
        join public.units u on u.id = pr.base_unit_id
       where l.stocktake_id = v_id and (not v_diff or l.counted_qty <> coalesce(l.system_qty, 0))
       order by pr.name collate "mn-x-icu", v.sku
       limit v_limit + 1 offset v_offset
    ) s;
  return jsonb_build_object(
    'items', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
               select x from jsonb_array_elements(v_rows) with ordinality t(x, n) where n <= v_limit) s),
    'has_more', jsonb_array_length(v_rows) > v_limit,
    'counted', (select count(*) from public.stocktake_lines l where l.stocktake_id = v_id),
    'plus', (select count(*) from public.stocktake_lines l where l.stocktake_id = v_id and l.counted_qty > coalesce(l.system_qty, 0)),
    'minus', (select count(*) from public.stocktake_lines l where l.stocktake_id = v_id and l.counted_qty < coalesce(l.system_qty, 0)));
end $$;
revoke all on function public.stocktake_lines_list(uuid, jsonb) from public, anon;
grant execute on function public.stocktake_lines_list(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Жагсаалт, дэлгэрэнгүй (invoker: RLS + stock.view). Өртөг буцаахгүй.
-- ---------------------------------------------------------------------------

-- Орлого, зарлагын баримтууд. p = {branch_id?, kind?: receipt|issue, limit? ≤50, offset?}
create or replace function public.stock_documents_list(p_org uuid, p jsonb default '{}') returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_branch uuid;
  v_kind   text := nullif(p ->> 'kind', '');
  v_limit  int;
  v_offset int;
  v_rows   jsonb;
begin
  begin
    v_branch := nullif(p ->> 'branch_id', '')::uuid;
    v_limit  := least(greatest(coalesce(nullif(p ->> 'limit', '')::int, 20), 1), 50);
    v_offset := least(greatest(coalesce(nullif(p ->> 'offset', '')::int, 0), 0), 100000);
  exception when others then
    raise exception 'Салбар буруу' using errcode = '22023', hint = 'stock.bad_branch';
  end;
  if v_kind is not null and v_kind not in ('receipt', 'issue') then
    raise exception 'Баримтын төрөл буруу' using errcode = '22023', hint = 'stock.bad_kind';
  end if;
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb) into v_rows
    from (
      select row_number() over (order by d.created_at desc, d.id desc) as n,
             jsonb_build_object('id', d.id, 'kind', d.kind, 'branch_id', d.branch_id, 'branch_code', b.code,
               'branch_name', b.name, 'reason', d.reason, 'supplier', d.supplier, 'reference', d.reference,
               'note', d.note, 'business_date', d.business_date, 'line_count', d.line_count,
               'created_at', d.created_at, 'by', pf.full_name) as x
        from public.stock_documents d
        join public.branches b on b.id = d.branch_id
        left join public.profiles pf on pf.id = d.created_by
       where d.organization_id = p_org
         and (v_branch is null or d.branch_id = v_branch)
         and (v_kind is null or d.kind = v_kind)
         and app.has_permission(p_org, 'stock.view', d.branch_id)
       order by d.created_at desc, d.id desc
       limit v_limit + 1 offset v_offset
    ) s;
  return jsonb_build_object(
    'items', (select coalesce(jsonb_agg(x order by n), '[]'::jsonb) from (
               select x, n from jsonb_array_elements(v_rows) with ordinality t(x, n) where n <= v_limit) s),
    'has_more', jsonb_array_length(v_rows) > v_limit);
end $$;
revoke all on function public.stock_documents_list(uuid, jsonb) from public, anon;
grant execute on function public.stock_documents_list(uuid, jsonb) to authenticated;

-- Нэг баримт ба мөрүүд (тоо нь үргэлж эерэг; төрөл нь орлого/зарлагыг заана).
create or replace function public.stock_document_get(p_org uuid, p_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_head jsonb;
  v_branch uuid;
begin
  select jsonb_build_object('id', d.id, 'kind', d.kind, 'branch_id', d.branch_id, 'branch_code', b.code,
           'branch_name', b.name, 'reason', d.reason, 'supplier', d.supplier, 'reference', d.reference,
           'note', d.note, 'business_date', d.business_date, 'line_count', d.line_count,
           'created_at', d.created_at, 'by', pf.full_name), d.branch_id
    into v_head, v_branch
    from public.stock_documents d
    join public.branches b on b.id = d.branch_id
    left join public.profiles pf on pf.id = d.created_by
   where d.id = p_id and d.organization_id = p_org;
  if v_head is null or not app.has_permission(p_org, 'stock.view', v_branch) then
    raise exception 'Баримт олдсонгүй' using errcode = '22023', hint = 'stock.doc_not_found';
  end if;
  return v_head || jsonb_build_object('lines', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'line', m.source_line, 'variant_id', m.variant_id, 'product_name', pr.name, 'variant_name', v.name,
             'sku', v.sku, 'unit', u.code, 'qty', abs(m.qty)) order by m.source_line), '[]'::jsonb)
      from public.stock_movements m
      join public.product_variants v on v.id = m.variant_id
      join public.products pr on pr.id = v.product_id
      join public.units u on u.id = pr.base_unit_id
     where m.branch_id = v_branch and m.source_type = v_head ->> 'kind' and m.source_id = p_id));
end $$;
revoke all on function public.stock_document_get(uuid, uuid) from public, anon;
grant execute on function public.stock_document_get(uuid, uuid) to authenticated;

-- Тооллогууд. p = {branch_id?, limit? ≤50, offset?}
create or replace function public.stocktakes_list(p_org uuid, p jsonb default '{}') returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_branch uuid;
  v_limit  int;
  v_offset int;
  v_rows   jsonb;
begin
  begin
    v_branch := nullif(p ->> 'branch_id', '')::uuid;
    v_limit  := least(greatest(coalesce(nullif(p ->> 'limit', '')::int, 20), 1), 50);
    v_offset := least(greatest(coalesce(nullif(p ->> 'offset', '')::int, 0), 0), 100000);
  exception when others then
    raise exception 'Салбар буруу' using errcode = '22023', hint = 'stock.bad_branch';
  end;
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb) into v_rows
    from (
      select row_number() over (order by s.created_at desc, s.id desc) as n,
             jsonb_build_object('id', s.id, 'branch_id', s.branch_id, 'branch_code', b.code, 'branch_name', b.name,
               'status', s.status, 'note', s.note, 'created_at', s.created_at, 'posted_at', s.posted_at,
               'by', pf.full_name,
               'counted', (select count(*) from public.stocktake_lines l where l.stocktake_id = s.id)) as x
        from public.stocktakes s
        join public.branches b on b.id = s.branch_id
        left join public.profiles pf on pf.id = s.created_by
       where s.organization_id = p_org
         and (v_branch is null or s.branch_id = v_branch)
         and app.has_permission(p_org, 'stock.view', s.branch_id)
       order by s.created_at desc, s.id desc
       limit v_limit + 1 offset v_offset
    ) q;
  return jsonb_build_object(
    'items', (select coalesce(jsonb_agg(x order by n), '[]'::jsonb) from (
               select x, n from jsonb_array_elements(v_rows) with ordinality t(x, n) where n <= v_limit) s),
    'has_more', jsonb_array_length(v_rows) > v_limit);
end $$;
revoke all on function public.stocktakes_list(uuid, jsonb) from public, anon;
grant execute on function public.stocktakes_list(uuid, jsonb) to authenticated;

-- Нэг тооллогын толгой ба хэрэглэгчийн эрх (тоолох, батлах).
create or replace function public.stocktake_get(p_org uuid, p_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v jsonb;
  v_branch uuid;
begin
  select jsonb_build_object('id', s.id, 'branch_id', s.branch_id, 'branch_code', b.code, 'branch_name', b.name,
           'status', s.status, 'note', s.note, 'created_at', s.created_at, 'posted_at', s.posted_at,
           'by', pf.full_name), s.branch_id
    into v, v_branch
    from public.stocktakes s
    join public.branches b on b.id = s.branch_id
    left join public.profiles pf on pf.id = s.created_by
   where s.id = p_id and s.organization_id = p_org;
  if v is null or not app.has_permission(p_org, 'stock.view', v_branch) then
    raise exception 'Тооллого олдсонгүй' using errcode = '22023', hint = 'stocktake.not_found';
  end if;
  return v || jsonb_build_object(
    'can_count', app.has_permission(p_org, 'stock.count', v_branch),
    'can_post', app.has_permission(p_org, 'stock.adjust', v_branch));
end $$;
revoke all on function public.stocktake_get(uuid, uuid) from public, anon;
grant execute on function public.stocktake_get(uuid, uuid) to authenticated;
