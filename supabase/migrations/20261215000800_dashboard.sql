-- =====================================================================
-- 1.7 Дашбоард: нэгтгэлийг бүрэн тооцох, дарааллыг хоослох (pg_cron), унших RPC.
--
-- Борлуулалтын RPC (post_sale, импорт) салбар-өдрийн дүнг шууд нэмдэг (net, баримт) ба
-- 'aggregates' дараалалд (pgmq) мессеж хийдэг. Тусдаа ажилчин (worker) одоогоор байхгүй тул
-- энд pg_cron минут тутам дарааллыг уншиж, тухайн салбар-өдрийг эх баримтаас бүрэн дахин тооцно:
-- өртөг, тоо ширхэг, төлбөрийн хэлбэр, барааны ба цагийн нэгтгэл. Дараалал хоосон бол
-- нэг жижиг уншилт л хийнэ (Supabase free plan-д ачаалалгүй).
--
-- Дашбоард зөвхөн нэгтгэлийн хүснэгт уншина (03-database-schema: түүхий sales-ээс тайлан гаргахгүй).
-- 1 жилийн барааны топ жагсаалтыг хурдан гаргахын тулд байгууллагын сарын нэгтгэл (monthly_variant_sales) нэмэв.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Нэмэлт багана, сарын барааны нэгтгэл
-- ---------------------------------------------------------------------
-- Өртөг тодорхойгүй мөрийн тоо: ашгийг «бүрэн биш» гэж харуулахад (0 өртөг гэж хуурахгүй).
alter table public.daily_branch_sales add column cost_missing_lines int not null default 0;

-- Байгууллагын түвшний барааны сарын нэгтгэл (салбаргүй): 1 жилийн топ бараа ~26 мянган мөрөөс.
-- Салбар бүрээр хадгалбал сард бараг бүх бараа салбар бүрт гардаг тул өдрийнхтэй ижил хэмжээтэй болдог.
-- Зөвхөн байгууллагын хэмжээнд dashboard.view эрхтэй хэрэглэгчид уншина.
create table public.monthly_variant_sales (
  organization_id  uuid not null references public.organizations(id),
  month            date not null check (extract(day from month) = 1),
  variant_id       uuid not null,
  qty              numeric(18,3) not null default 0,
  net              numeric(18,2) not null default 0,
  cogs             numeric(20,4) not null default 0,
  primary key (organization_id, month, variant_id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);
alter table public.monthly_variant_sales enable row level security;
create policy monthly_variant_sales_read on public.monthly_variant_sales for select to authenticated
  using (organization_id = any ((select app.org_ids())::uuid[])
         and app.has_permission(organization_id, 'dashboard.view'));
-- Өртгийн багана нуух (бусад нэгтгэлийн хүснэгттэй адил), шууд бичихгүй.
revoke all on public.monthly_variant_sales from anon, authenticated;
grant select (organization_id, month, variant_id, qty, net) on public.monthly_variant_sales to authenticated;

-- Шинэ багана зөвхөн RPC-ээр уншигдана (баганын эрх өгөхгүй).

-- ---------------------------------------------------------------------
-- 2. Нэг салбар-өдрийг эх баримтаас бүрэн дахин тооцох
-- ---------------------------------------------------------------------
create or replace function app.refresh_sales_aggregates(p_branch uuid, p_date date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org   uuid;
  v_tz    text;
  v_month date := date_trunc('month', p_date)::date;
begin
  select b.organization_id, o.timezone into v_org, v_tz
    from public.branches b join public.organizations o on o.id = b.organization_id
   where b.id = p_branch;
  if v_org is null or p_date is null then return; end if;

  -- Салбар-өдөр. Борлуулалтгүй болсон (бүгд хүчингүй) өдрийн мөрийг тэглэнэ, шинээр үүсгэхгүй.
  with s as (
    select s.id, s.kind, s.subtotal, s.discount_total, s.total,
           case when s.kind = 'sale' then 1 else -1 end as sg
      from public.sales s
     where s.branch_id = p_branch and s.business_date = p_date and s.status = 'completed'
  ),
  li as (
    select sum(s.sg * si.base_qty) as qty,
           sum(s.sg * si.base_qty * si.unit_cost) as cogs,
           count(*) filter (where si.unit_cost is null and pr.kind <> 'service') as missing
      from s
      join public.sale_items si on si.sale_id = s.id and si.business_date = p_date
      join public.product_variants v on v.id = si.variant_id
      join public.products pr on pr.id = v.product_id
  ),
  pay as (
    select coalesce(jsonb_object_agg(x.method, x.amount), '{}'::jsonb) as by_payment
      from (select sp.method::text as method, sum(s.sg * sp.amount) as amount
              from s join public.sale_payments sp on sp.sale_id = s.id
             group by sp.method) x
  ),
  tot as (
    select count(*) as n,
           coalesce(sum(subtotal) filter (where kind = 'sale'), 0) as gross,
           coalesce(sum(discount_total) filter (where kind = 'sale'), 0) as discounts,
           coalesce(sum(total) filter (where kind = 'return'), 0) as returns,
           coalesce(sum(sg * total), 0) as net,
           count(*) filter (where kind = 'sale') as receipts,
           count(*) filter (where kind = 'return') as return_receipts
      from s
  )
  insert into public.daily_branch_sales as d (organization_id, branch_id, business_date, gross, discounts, returns,
                                              net, cogs, receipts, return_receipts, items_qty, by_payment,
                                              cost_missing_lines, updated_at)
  select v_org, p_branch, p_date, tot.gross, tot.discounts, tot.returns, tot.net, coalesce(li.cogs, 0),
         tot.receipts, tot.return_receipts, coalesce(li.qty, 0), pay.by_payment, coalesce(li.missing, 0), now()
    from tot, li, pay
   where tot.n > 0
      or exists (select 1 from public.daily_branch_sales x where x.branch_id = p_branch and x.business_date = p_date)
  on conflict (branch_id, business_date) do update set
    gross = excluded.gross, discounts = excluded.discounts, returns = excluded.returns, net = excluded.net,
    cogs = excluded.cogs, receipts = excluded.receipts, return_receipts = excluded.return_receipts,
    items_qty = excluded.items_qty, by_payment = excluded.by_payment,
    cost_missing_lines = excluded.cost_missing_lines, updated_at = now();

  -- Бараа-өдөр. Хуучин мөрийг хадгалж, сарын нэгтгэлд зөвхөн зөрүүг нэмнэ (сарыг бүхэлд нь дахин тооцохгүй).
  create temp table if not exists _dv_old (variant_id uuid, qty numeric, net numeric, cogs numeric) on commit drop;
  truncate pg_temp._dv_old;
  with del as (
    delete from public.daily_variant_sales where branch_id = p_branch and business_date = p_date
    returning variant_id, qty, net, cogs)
  insert into pg_temp._dv_old select * from del;

  insert into public.daily_variant_sales (organization_id, branch_id, business_date, variant_id, qty, net, cogs)
  select v_org, p_branch, p_date, si.variant_id,
         sum(case when s.kind = 'sale' then si.base_qty else -si.base_qty end),
         sum(case when s.kind = 'sale' then si.line_total else -si.line_total end),
         coalesce(sum(case when s.kind = 'sale' then 1 else -1 end * si.base_qty * si.unit_cost), 0)
    from public.sales s
    join public.sale_items si on si.sale_id = s.id and si.business_date = p_date
   where s.branch_id = p_branch and s.business_date = p_date and s.status = 'completed'
   group by si.variant_id;

  insert into public.monthly_variant_sales as m (organization_id, month, variant_id, qty, net, cogs)
  select v_org, v_month, x.variant_id, sum(x.qty), sum(x.net), sum(x.cogs)
    from (select d.variant_id, d.qty, d.net, d.cogs from public.daily_variant_sales d
           where d.branch_id = p_branch and d.business_date = p_date
          union all
          select o.variant_id, -o.qty, -o.net, -o.cogs from pg_temp._dv_old o) x
   group by x.variant_id
  having sum(x.qty) <> 0 or sum(x.net) <> 0 or sum(x.cogs) <> 0
  on conflict (organization_id, month, variant_id) do update set
    qty = m.qty + excluded.qty, net = m.net + excluded.net, cogs = m.cogs + excluded.cogs;

  -- Цаг (байгууллагын цагийн бүсээр)
  delete from public.hourly_branch_sales where branch_id = p_branch and business_date = p_date;
  insert into public.hourly_branch_sales (organization_id, branch_id, business_date, hour, net, receipts)
  select v_org, p_branch, p_date, extract(hour from s.sold_at at time zone v_tz)::smallint,
         sum(case when s.kind = 'sale' then s.total else -s.total end),
         count(*) filter (where s.kind = 'sale')
    from public.sales s
   where s.branch_id = p_branch and s.business_date = p_date and s.status = 'completed'
   group by 4;

end $$;
revoke all on function app.refresh_sales_aggregates(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Дарааллыг хоослох: давхардлыг нэгтгэж, салбар-өдөр бүрийг нэг удаа тооцно
-- ---------------------------------------------------------------------
create or replace function app.drain_aggregates(p_max int default 500) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n  int := 0;
  r    record;
  v_re text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if to_regnamespace('pgmq') is null then return 0; end if;
  -- Нэг зэрэг нэг л хоослолт (cron давхцах, гар дуудлага): нэгтгэлийн зөрүүг давхар нэмэхгүй
  if not pg_try_advisory_xact_lock(hashtext('retail.drain_aggregates')) then return 0; end if;
  create temp table if not exists _aggq (msg_id bigint, branch_id text, business_date text) on commit drop;
  truncate pg_temp._aggq;
  -- vt 120 сек: тооцоо унавал мессеж 2 минутын дараа дахин харагдана
  insert into pg_temp._aggq
  select q.msg_id, q.message ->> 'branch_id', q.message ->> 'business_date'
    from pgmq.read('aggregates', 120, least(greatest(coalesce(p_max, 500), 1), 5000)) q;

  for r in select distinct a.branch_id::uuid as branch_id, a.business_date::date as business_date
             from pg_temp._aggq a
            where a.branch_id ~ v_re and a.business_date ~ '^\d{4}-\d{2}-\d{2}$'
  loop
    perform app.refresh_sales_aggregates(r.branch_id, r.business_date);
    v_n := v_n + 1;
  end loop;

  -- Буруу хэлбэртэй мессежийг ч устгана (дахин дахин уншигдахгүй)
  perform pgmq.delete('aggregates', array(select a.msg_id from pg_temp._aggq a));
  return v_n;
end $$;
revoke all on function app.drain_aggregates(int) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. pg_cron: минут тутам дараалал хоослох, cron-ийн түүхийг 3 хоногоос хэтрүүлэхгүй (DB-ийн хэмжээ)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('retail-aggregates', '* * * * *', 'select app.drain_aggregates()');
    perform cron.schedule('retail-cron-history', '17 3 * * *',
      $c$delete from cron.job_run_details where end_time < now() - interval '3 days'$c$);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5. Одоо байгаа борлуулалтыг нэг удаа бүрэн тооцох (backfill)
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select distinct s.branch_id, s.business_date from public.sales s loop
    perform app.refresh_sales_aggregates(r.branch_id, r.business_date);
  end loop;
  -- Сарын нэгтгэлийг өдрийнхөөс нэг мөр болгон баталгаажуулна
  delete from public.monthly_variant_sales;
  insert into public.monthly_variant_sales (organization_id, month, variant_id, qty, net, cogs)
  select d.organization_id, date_trunc('month', d.business_date)::date, d.variant_id, sum(d.qty), sum(d.net), sum(d.cogs)
    from public.daily_variant_sales d group by 1, 2, 3;
end $$;

-- ---------------------------------------------------------------------
-- 6. Дашбоардын RPC: нэг дуудлагаар бүх widget-ийн өгөгдөл (нимгэн JSON, хэдэн КБ)
--    p = {from?: date, to?: date (≤ 366 хоног), branch_id?: uuid}
--    Эрх: dashboard.view салбар бүрээр. Өртөг, ашиг зөвхөн reports.finance.view бүх сонгосон салбарт байвал.
--    Өгөгдөлгүй өдөр/салбарыг 0 гэж нөхөхгүй (has_data = false) — клиент «Өгөгдөл ирээгүй» гэж харуулна.
-- ---------------------------------------------------------------------
create or replace function public.dashboard(p_org uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz     text;
  v_today  date;
  v_from   date;
  v_to     date;
  v_pfrom  date;
  v_pto    date;
  v_branch uuid;
  v_br     uuid[];
  v_fin    boolean;
  v_all    boolean;  -- байгууллагын бүх салбар (сарын байгууллагын нэгтгэлийг ашиглаж болно)
  v_m1     date;   -- бүтэн сарын эхлэл (сарын нэгтгэлээс уншина)
  v_m2     date;   -- бүтэн сарын төгсгөл (онцгой)
  v_out    jsonb;
begin
  select o.timezone into v_tz from public.organizations o where o.id = p_org;
  if v_tz is null or not (p_org = any (app.org_ids())) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  v_today := (now() at time zone v_tz)::date;

  begin
    v_to     := coalesce(nullif(p ->> 'to', '')::date, v_today);
    v_from   := coalesce(nullif(p ->> 'from', '')::date, v_to);
    v_branch := nullif(p ->> 'branch_id', '')::uuid;
  exception when others then
    raise exception 'Огноо буруу' using errcode = '22023', hint = 'dashboard.bad_range';
  end;
  -- Бэлэн муж: «өнөөдөр»-ийг байгууллагын цагийн бүсээр DB тооцно (хөтөч, Vercel-ийн бүсээс хамаарахгүй).
  if coalesce(p ->> 'preset', '') <> '' then
    case p ->> 'preset'
      when 'today'      then v_from := v_today;      v_to := v_today;
      when 'yesterday'  then v_from := v_today - 1;  v_to := v_today - 1;
      when '7d'         then v_from := v_today - 6;  v_to := v_today;
      when '30d'        then v_from := v_today - 29; v_to := v_today;
      when 'mtd'        then v_from := date_trunc('month', v_today)::date; v_to := v_today;
      when 'prev_month' then v_to := date_trunc('month', v_today)::date - 1;
                             v_from := date_trunc('month', v_to)::date;
      when 'ytd'        then v_from := date_trunc('year', v_today)::date; v_to := v_today;
      else raise exception 'Муж буруу' using errcode = '22023', hint = 'dashboard.bad_range';
    end case;
  end if;
  if v_from > v_to or v_to - v_from > 365 then
    raise exception 'Огнооны муж буруу' using errcode = '22023', hint = 'dashboard.bad_range';
  end if;
  v_pto   := v_from - 1;
  v_pfrom := v_pto - (v_to - v_from);

  v_br := array(
    select b.id from public.branches b
     where b.organization_id = p_org          -- архивласан салбарын өнгөрсөн борлуулалт нийт дүнд орно
       and (v_branch is null or b.id = v_branch)
       and app.has_permission(p_org, 'dashboard.view', b.id));
  if cardinality(v_br) = 0 and not app.has_permission(p_org, 'dashboard.view') then
    raise exception 'Дашбоард харах эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  v_fin := cardinality(v_br) > 0
           and not exists (select 1 from unnest(v_br) x(id) where not app.has_permission(p_org, 'reports.finance.view', x.id));

  v_all := v_branch is null and app.has_permission(p_org, 'dashboard.view');

  -- Топ бараа: бүх салбарын эрхтэй бол бүтэн сарууд байгууллагын сарын нэгтгэлээс, ирмэгийн өдрүүд
  -- өдрийн нэгтгэлээс. Салбарын хүрээтэй хэрэглэгчид зөвхөн өдрийн нэгтгэлээс (өөрийн салбарууд).
  v_m1 := case when v_from = date_trunc('month', v_from)::date then v_from
               else (date_trunc('month', v_from) + interval '1 month')::date end;
  v_m2 := date_trunc('month', v_to + 1)::date;
  if v_m2 < v_m1 or not v_all then v_m2 := v_m1; end if;

  with
  cur as (
    select d.* from public.daily_branch_sales d
     where d.branch_id = any (v_br) and d.business_date between v_from and v_to),
  prev as (
    select d.* from public.daily_branch_sales d
     where d.branch_id = any (v_br) and d.business_date between v_pfrom and v_pto),
  kpi as (
    select jsonb_build_object(
             'rows', count(*), 'days', count(distinct business_date),
             'net', coalesce(sum(net), 0), 'gross', coalesce(sum(gross), 0),
             'discounts', coalesce(sum(discounts), 0), 'returns', coalesce(sum(returns), 0),
             'receipts', coalesce(sum(receipts), 0), 'return_receipts', coalesce(sum(return_receipts), 0),
             'items_qty', coalesce(sum(items_qty), 0),
             'cogs', case when v_fin then coalesce(sum(cogs), 0) end,
             'cost_missing', case when v_fin then coalesce(sum(cost_missing_lines), 0) end,
             'updated_at', max(updated_at)) as j
      from cur),
  pkpi as (
    select jsonb_build_object(
             'rows', count(*), 'net', coalesce(sum(net), 0), 'receipts', coalesce(sum(receipts), 0),
             'items_qty', coalesce(sum(items_qty), 0),
             'cogs', case when v_fin then coalesce(sum(cogs), 0) end,
             'cost_missing', case when v_fin then coalesce(sum(cost_missing_lines), 0) end) as j
      from prev),
  days as (
    select coalesce(jsonb_agg(jsonb_build_object('d', x.business_date, 'net', x.net, 'receipts', x.receipts)
                              order by x.business_date), '[]'::jsonb) as j
      from (select business_date, sum(net) as net, sum(receipts) as receipts from cur group by business_date) x),
  pays as (
    select coalesce(jsonb_object_agg(x.k, x.v), '{}'::jsonb) as j
      from (select e.key as k, sum(e.value::numeric) as v
              from cur, jsonb_each_text(cur.by_payment) e group by e.key) x),
  brs as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', b.id, 'code', b.code, 'name', b.name, 'lat', b.lat, 'lng', b.lng,
             'net', c.net, 'receipts', c.receipts, 'prev_net', pv.net,
             'has_data', c.n is not null, 'prev_has_data', pv.n is not null)
             order by coalesce(c.net, 0) desc, b.code), '[]'::jsonb) as j
      from public.branches b
      left join (select branch_id, count(*) as n, sum(net) as net, sum(receipts) as receipts
                   from cur group by branch_id) c on c.branch_id = b.id
      left join (select branch_id, count(*) as n, sum(net) as net from prev group by branch_id) pv on pv.branch_id = b.id
     where b.id = any (v_br) and (b.archived_at is null or c.n is not null)),
  hrs as (
    select coalesce(jsonb_agg(jsonb_build_object('h', x.hour, 'net', x.net, 'receipts', x.receipts) order by x.hour),
                    '[]'::jsonb) as j
      from (select h.hour, sum(h.net) as net, sum(h.receipts) as receipts
              from public.hourly_branch_sales h
             where h.branch_id = any (v_br) and h.business_date between v_from and v_to
             group by h.hour) x),
  vs as (
    select m.variant_id, m.qty, m.net, m.cogs from public.monthly_variant_sales m
     where m.organization_id = p_org and m.month >= v_m1 and m.month < v_m2
    union all
    select d.variant_id, d.qty, d.net, d.cogs from public.daily_variant_sales d
     where d.branch_id = any (v_br) and d.business_date between v_from and v_to
       and not (d.business_date >= v_m1 and d.business_date < v_m2)),
  topv as (
    select variant_id, sum(qty) as qty, sum(net) as net, sum(cogs) as cogs
      from vs group by variant_id order by sum(net) desc limit 10),
  tops as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'variant_id', t.variant_id, 'product_name', pr.name, 'variant_name', v.name, 'sku', v.sku,
             'qty', t.qty, 'net', t.net, 'cogs', case when v_fin then t.cogs end)
             order by t.net desc), '[]'::jsonb) as j
      from topv t
      join public.product_variants v on v.id = t.variant_id
      join public.products pr on pr.id = v.product_id)
  select jsonb_build_object(
           'from', v_from, 'to', v_to, 'prev_from', v_pfrom, 'prev_to', v_pto, 'today', v_today,
           'finance', v_fin, 'kpi', kpi.j, 'prev', pkpi.j, 'days', days.j, 'payments', pays.j,
           'branches', brs.j, 'hours', hrs.j, 'top', tops.j)
    into v_out
    from kpi, pkpi, days, pays, brs, hrs, tops;
  return v_out;
end $$;
revoke all on function public.dashboard(uuid, jsonb) from public, anon;
grant execute on function public.dashboard(uuid, jsonb) to authenticated;
