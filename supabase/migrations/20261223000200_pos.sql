-- =====================================================================
-- 1.8 Хөнгөн POS (1Б): ээлж, бар кодоор хайх, касс дээр борлуулалт ба буцаалт, баримтын дугаар,
-- баримт хэвлэх өгөгдөл, ээлжийн хаалт (Z-тайлан). Тооцоо бүгд post_sale-д (record_sale-аар).
-- Эрх: sales.create, sales.refund (limits.max_amount), sales.discount (limits.max_pct), shift.manage.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Эрхийн хязгаар: тухайн салбарт тохирох олголтуудаас хамгийн өндөр хязгаар.
--    Аль нэг олголт хязгааргүй (limits-д түлхүүргүй) бол null = хязгааргүй.
-- ---------------------------------------------------------------------
create or replace function app.permission_limit(p_org uuid, p_perm text, p_branch uuid, p_key text)
returns numeric
language sql stable security definer set search_path = '' as $$
  select case when bool_or(rp.limits is null or not (rp.limits ? p_key)) then null
              else max((rp.limits ->> p_key)::numeric) end
    from public.memberships m
    join public.role_assignments ra on ra.membership_id = m.id
         and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now())
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_code = p_perm
    left join public.branches b on b.id = p_branch and b.organization_id = p_org
   where m.user_id = (select auth.uid()) and m.status = 'active' and m.organization_id = p_org
     and ((ra.branch_id is null and ra.region_id is null)
          or ra.branch_id = p_branch
          or (ra.branch_id is null and ra.region_id = b.region_id));
$$;
revoke all on function app.permission_limit(uuid, text, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Ээлж нээх: нэг кассад нэг нээлттэй ээлж. Өөрийнхөө нээлттэй ээлжийг дахин нээвэл түүнийг буцаана.
-- ---------------------------------------------------------------------
create or replace function public.pos_open_shift(p_device uuid, p_opening_cash numeric default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d   public.devices%rowtype;
  o   public.organizations%rowtype;
  v_member uuid;
  s   public.shifts%rowtype;
begin
  select * into d from public.devices where id = p_device and archived_at is null;
  if not found or not app.has_permission(d.organization_id, 'shift.manage', d.branch_id) then
    raise exception 'Ээлж нээх эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  select * into o from public.organizations where id = d.organization_id and status = 'active';
  if not found then raise exception 'Байгууллага идэвхгүй' using errcode = 'P0001', hint = 'org.inactive'; end if;
  if p_opening_cash is null or p_opening_cash < 0 or p_opening_cash > 999999999 then
    raise exception 'Эхний бэлэн мөнгө буруу' using errcode = '22023', hint = 'pos.bad_amount';
  end if;
  select m.id into v_member from public.memberships m
   where m.organization_id = d.organization_id and m.user_id = (select auth.uid()) and m.status = 'active';

  select * into s from public.shifts where device_id = p_device and status = 'open';
  if found then
    if s.opened_by <> v_member then
      raise exception 'Энэ кассад өөр хүний ээлж нээлттэй' using errcode = 'P0001', hint = 'pos.shift_taken';
    end if;
    return jsonb_build_object('id', s.id, 'business_date', s.business_date, 'opening_cash', s.opening_cash, 'resumed', true);
  end if;

  insert into public.shifts (organization_id, branch_id, device_id, opened_by, business_date, opening_cash)
  values (d.organization_id, d.branch_id, d.id, v_member, (now() at time zone o.timezone)::date, round(p_opening_cash, 2))
  returning * into s;
  update public.devices set last_seen_at = now() where id = d.id;
  return jsonb_build_object('id', s.id, 'business_date', s.business_date, 'opening_cash', s.opening_cash, 'resumed', false);
end $$;
revoke all on function public.pos_open_shift(uuid, numeric) from public, anon;
grant execute on function public.pos_open_shift(uuid, numeric) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Бар код / SKU-гаар бараа олох (касс): салбарын үнэ, эс бөгөөс байгууллагын үнэ; савлагааны нэгжийн үржвэр.
-- ---------------------------------------------------------------------
create or replace function public.pos_lookup(p_branch uuid, p_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org  uuid;
  v_code text := btrim(coalesce(p_code, ''));
  r      record;
begin
  select b.organization_id into v_org from public.branches b where b.id = p_branch;
  if v_org is null or not app.has_permission(v_org, 'sales.create', p_branch) then
    raise exception 'Борлуулалт хийх эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  if char_length(v_code) not between 1 and 64 then return null; end if;

  select v.id as variant_id, v.sku, coalesce(nullif(v.name, ''), pr.name) as variant_name, pr.name as product_name,
         bc.unit_id, coalesce(pu.factor, 1) as factor, u.name as unit_name
    into r
    from public.product_variants v
    join public.products pr on pr.id = v.product_id and pr.archived_at is null
    left join public.barcodes bc on bc.variant_id = v.id and bc.organization_id = v_org and bc.barcode = v_code
    left join public.product_units pu on pu.product_id = pr.id and pu.unit_id = bc.unit_id
    left join public.units u on u.id = bc.unit_id
   where v.organization_id = v_org and v.archived_at is null
     and (bc.id is not null or upper(v.sku) = upper(v_code))
   order by (bc.id is not null) desc
   limit 1;
  if not found then return null; end if;

  return jsonb_build_object(
    'variant_id', r.variant_id, 'sku', r.sku,
    'label', case when r.variant_name = r.product_name then r.product_name
                  else r.product_name || ' · ' || r.variant_name end,
    'unit_id', r.unit_id, 'unit_name', r.unit_name, 'factor', r.factor,
    'price', (select round(vp.price * r.factor, 2) from public.variant_prices vp
               where vp.variant_id = r.variant_id and upper_inf(vp.valid) and lower(vp.valid) <= clock_timestamp()
                 and (vp.branch_id = p_branch or vp.branch_id is null)
               order by vp.branch_id is null limit 1));
end $$;
revoke all on function public.pos_lookup(uuid, text) from public, anon;
grant execute on function public.pos_lookup(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Касс дээрх борлуулалт / буцаалт. p = {id, shift_id, kind?, original_sale_id?, customer_tin?, items, payments}
--    Нээлттэй ээлжтэй кассаар, баримтын дугаарыг кассын дараалалаар (S01-K1-000123).
-- ---------------------------------------------------------------------
create or replace function public.pos_checkout(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id     uuid := (p ->> 'id')::uuid;
  v_kind   text := coalesce(p ->> 'kind', 'sale');
  s        public.shifts%rowtype;
  v_dev    public.devices%rowtype;
  v_bcode  text;
  v_seq    bigint;
  v_no     text;
  v_res    jsonb;
  v_total  numeric(14,2) := 0;
  v_limit  numeric;
  v_left   numeric(14,2);
  it       jsonb;
  v_gross  numeric(14,2);
  v_disc   numeric(14,2);
  v_orig   public.sales%rowtype;
begin
  if v_id is null then raise exception 'id заавал' using errcode = '22023', hint = 'sale.empty'; end if;
  -- Идемпотент: сүлжээ тасраад дахин дарвал өмнөх баримтыг (шинэ дугааргүй) буцаана
  if exists (select 1 from public.sales where id = v_id) then
    return (select jsonb_build_object('id', x.id, 'duplicate', true, 'total', x.total, 'receipt_no', x.receipt_no)
              from public.sales x where x.id = v_id and x.organization_id = any ((select app.org_ids())::uuid[]));
  end if;

  select * into s from public.shifts where id = (p ->> 'shift_id')::uuid;
  if not found or s.status <> 'open' then
    raise exception 'Ээлж нээгдээгүй' using errcode = 'P0001', hint = 'pos.shift_closed';
  end if;
  if not app.has_permission(s.organization_id, case when v_kind = 'sale' then 'sales.create' else 'sales.refund' end, s.branch_id) then
    raise exception 'Энэ салбарт эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  if v_kind not in ('sale', 'return') then raise exception 'kind буруу' using errcode = '22023', hint = 'sale.empty'; end if;

  -- Мөрүүд: хөнгөлөлтийн эрх, хувь
  for it in select * from jsonb_array_elements(coalesce(p -> 'items', '[]')) loop
    v_gross := round((it ->> 'qty')::numeric * (it ->> 'unit_price')::numeric, 2);
    v_disc  := coalesce((it ->> 'discount_amount')::numeric, 0);
    if v_disc < 0 or v_disc > v_gross then
      raise exception 'Хөнгөлөлт буруу' using errcode = '22023', hint = 'pos.bad_discount';
    end if;
    if v_kind = 'sale' and v_disc > 0 then
      if not app.has_permission(s.organization_id, 'sales.discount', s.branch_id) then
        raise exception 'Хөнгөлөлт өгөх эрхгүй' using errcode = '42501', hint = 'pos.discount_forbidden';
      end if;
      v_limit := app.permission_limit(s.organization_id, 'sales.discount', s.branch_id, 'max_pct');
      if v_limit is not null and v_gross > 0 and v_disc * 100 > v_limit * v_gross then
        raise exception 'Хөнгөлөлт эрхийн хязгаараас их (% %%)', v_limit using errcode = 'P0001', hint = 'pos.discount_limit';
      end if;
    end if;
    v_total := v_total + v_gross - v_disc;
  end loop;

  -- Буцаалт: эх баримт заавал, үлдсэн дүнгээс хэтрэхгүй, эрхийн дүнгийн хязгаар
  if v_kind = 'return' then
    select * into v_orig from public.sales
     where id = (p ->> 'original_sale_id')::uuid and organization_id = s.organization_id
       and kind = 'sale' and status <> 'voided';
    if not found then
      raise exception 'Буцаах эх баримт олдсонгүй' using errcode = 'P0002', hint = 'sale.return_bad_original';
    end if;
    select v_orig.total - coalesce(sum(r.total), 0) into v_left from public.sales r
     where r.original_sale_id = v_orig.id and r.status <> 'voided';
    if v_total > v_left then
      raise exception 'Буцаалт эх баримтын дүнгээс их' using errcode = 'P0001', hint = 'sale.return_exceeds';
    end if;
    v_limit := app.permission_limit(s.organization_id, 'sales.refund', s.branch_id, 'max_amount');
    if v_limit is not null and v_total > v_limit then
      raise exception 'Буцаалтын дүн эрхийн хязгаараас их' using errcode = 'P0001', hint = 'pos.refund_limit';
    end if;
  end if;

  -- Баримтын дугаар: кассын дараалал (мөрийн түгжээ)
  update public.devices set receipt_seq = receipt_seq + 1, last_seen_at = now()
   where id = s.device_id returning * into v_dev;
  select b.code into v_bcode from public.branches b where b.id = s.branch_id;
  v_no := v_bcode || '-' || v_dev.code || '-' || lpad(v_dev.receipt_seq::text, 6, '0');

  v_res := public.record_sale(jsonb_build_object(
    'id', v_id, 'organization_id', s.organization_id, 'branch_id', s.branch_id, 'device_id', s.device_id,
    'shift_id', s.id, 'kind', v_kind, 'original_sale_id', v_orig.id, 'receipt_no', v_no, 'source', 'pos',
    'sold_at', now(), 'customer_tin', nullif(p ->> 'customer_tin', ''),
    'items', p -> 'items', 'payments', p -> 'payments'));
  return v_res || jsonb_build_object('receipt_no', v_no);
end $$;
revoke all on function public.pos_checkout(jsonb) from public, anon;
grant execute on function public.pos_checkout(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Баримт: хэвлэх ба буцаалтад (дугаар эсвэл ID-аар). Мөр бүрт өмнө буцаасан тоо.
-- ---------------------------------------------------------------------
create or replace function public.pos_receipt(p_org uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  x  public.sales%rowtype;
  o  public.organizations%rowtype;
begin
  select * into x from public.sales
   where organization_id = p_org
     and (id::text = p ->> 'id' or receipt_no = upper(btrim(p ->> 'receipt_no')))
   order by sold_at desc limit 1;
  if not found or not (app.has_permission(p_org, 'sales.create', x.branch_id)
                       or app.has_permission(p_org, 'sales.refund', x.branch_id)) then
    return null;   -- эрхгүй, байхгүй хоёрыг ялгахгүй
  end if;
  select * into o from public.organizations where id = p_org;

  return jsonb_build_object(
    'id', x.id, 'kind', x.kind, 'status', x.status, 'receipt_no', x.receipt_no, 'sold_at', x.sold_at,
    'subtotal', x.subtotal, 'discount_total', x.discount_total, 'vat_total', x.vat_total,
    'city_tax_total', x.city_tax_total, 'total', x.total, 'customer_tin', x.customer_tin,
    'original_receipt_no', (select r.receipt_no from public.sales r where r.id = x.original_sale_id),
    'org', jsonb_build_object('name', o.display_name, 'legal_name', o.legal_name, 'registry_no', o.registry_no),
    'branch', (select jsonb_build_object('code', b.code, 'name', b.name, 'address', b.address_line, 'phone', b.phone)
                 from public.branches b where b.id = x.branch_id),
    'device', (select d.code from public.devices d where d.id = x.device_id),
    'cashier', (select coalesce(m.display_name, '') from public.memberships m where m.id = x.cashier_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
               'line_no', si.line_no, 'variant_id', si.variant_id, 'unit_id', si.unit_id, 'sku', v.sku,
               'name', case when coalesce(nullif(v.name, ''), pr.name) = pr.name then pr.name else pr.name || ' · ' || v.name end,
               'qty', si.qty, 'unit_price', si.unit_price, 'discount_amount', si.discount_amount,
               'line_total', si.line_total,
               'returned_qty', coalesce((select sum(ri.qty) from public.sale_items ri
                                           join public.sales r on r.id = ri.sale_id
                                          where r.original_sale_id = x.id and r.status <> 'voided'
                                            and ri.variant_id = si.variant_id
                                            and ri.unit_id is not distinct from si.unit_id), 0))
               order by si.line_no)
               from public.sale_items si
               join public.product_variants v on v.id = si.variant_id
               join public.products pr on pr.id = v.product_id
              where si.sale_id = x.id), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', sp.method, 'amount', sp.amount,
                                                              'tendered', sp.tendered))
                            from public.sale_payments sp where sp.sale_id = x.id), '[]'));
end $$;
revoke all on function public.pos_receipt(uuid, jsonb) from public, anon;
grant execute on function public.pos_receipt(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 6. Ээлжийн тайлан ба хаалт (Z-тайлан). Хүлээгдэх бэлэн = эхний + бэлэн борлуулалт − бэлэн буцаалт.
-- ---------------------------------------------------------------------
create or replace function app.shift_totals(p_shift uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'receipts', count(*) filter (where x.kind = 'sale'),
    'returns', count(*) filter (where x.kind = 'return'),
    'gross', coalesce(sum(x.subtotal) filter (where x.kind = 'sale'), 0),
    'discounts', coalesce(sum(x.discount_total) filter (where x.kind = 'sale'), 0),
    'returns_total', coalesce(sum(x.total) filter (where x.kind = 'return'), 0),
    'net', coalesce(sum(case when x.kind = 'sale' then x.total else -x.total end), 0),
    'vat', coalesce(sum(case when x.kind = 'sale' then x.vat_total else -x.vat_total end), 0),
    'by_method', coalesce((select jsonb_object_agg(m.method, m.amount) from (
        select sp.method, sum(case when y.kind = 'sale' then sp.amount else -sp.amount end) as amount
          from public.sale_payments sp join public.sales y on y.id = sp.sale_id
         where y.shift_id = p_shift and y.status <> 'voided'
         group by sp.method) m), '{}'))
    from public.sales x where x.shift_id = p_shift and x.status <> 'voided';
$$;
revoke all on function app.shift_totals(uuid) from public, anon, authenticated;

create or replace function public.pos_shift_report(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.shifts%rowtype; v_tot jsonb; v_expected numeric(14,2);
begin
  select * into s from public.shifts where id = p_shift;
  if not found or not (app.has_permission(s.organization_id, 'shift.manage', s.branch_id)
                       or app.has_permission(s.organization_id, 'reports.view', s.branch_id)) then
    raise exception 'Ээлжийн тайлан харах эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  v_tot := app.shift_totals(s.id);
  v_expected := coalesce(s.expected_cash, s.opening_cash + coalesce((v_tot -> 'by_method' ->> 'cash')::numeric, 0));
  return v_tot || jsonb_build_object(
    'id', s.id, 'status', s.status, 'business_date', s.business_date, 'opened_at', s.opened_at,
    'closed_at', s.closed_at, 'opening_cash', s.opening_cash, 'expected_cash', v_expected,
    'counted_cash', s.counted_cash, 'cash_difference', s.cash_difference,
    'device', (select d.code from public.devices d where d.id = s.device_id),
    'branch', (select b.code || ' · ' || b.name from public.branches b where b.id = s.branch_id),
    'opened_by', (select coalesce(m.display_name, '') from public.memberships m where m.id = s.opened_by));
end $$;
revoke all on function public.pos_shift_report(uuid) from public, anon;
grant execute on function public.pos_shift_report(uuid) to authenticated;

create or replace function public.pos_close_shift(p_shift uuid, p_counted_cash numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.shifts%rowtype; v_tot jsonb;
begin
  select * into s from public.shifts where id = p_shift for update;
  if not found or not app.has_permission(s.organization_id, 'shift.manage', s.branch_id) then
    raise exception 'Ээлж хаах эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  if s.status <> 'open' then raise exception 'Ээлж хаагдсан' using errcode = 'P0001', hint = 'pos.shift_closed'; end if;
  if p_counted_cash is null or p_counted_cash < 0 or p_counted_cash > 999999999 then
    raise exception 'Тоолсон бэлэн мөнгө буруу' using errcode = '22023', hint = 'pos.bad_amount';
  end if;
  v_tot := app.shift_totals(s.id);
  update public.shifts set status = 'closed', closed_at = now(),
         closed_by = (select m.id from public.memberships m
                       where m.organization_id = s.organization_id and m.user_id = (select auth.uid())),
         expected_cash = s.opening_cash + coalesce((v_tot -> 'by_method' ->> 'cash')::numeric, 0),
         counted_cash = round(p_counted_cash, 2)
   where id = s.id;
  return public.pos_shift_report(s.id);
end $$;
revoke all on function public.pos_close_shift(uuid, numeric) from public, anon;
grant execute on function public.pos_close_shift(uuid, numeric) to authenticated;
