-- =====================================================================
-- 2-р шат (эхлэл): офлайн касс.
--   1) pos_catalog: салбарын бараа, бар код, үнийг төхөөрөмжид татах (IndexedDB).
--   2) pos_sync_sale: офлайн хийсэн борлуулалтыг интернэт орохоор илгээх — id-аар идемпотент,
--      кассын офлайн дугаар (S01-K1-X…), бодит борлуулсан цаг. Үлдэгдлээр хориглохгүй (бараа аль хэдийн
--      гарсан), харин сөрөг болсон үлдэгдлийг хариунд ба pos_offline_report-д харуулна.
--   3) sales.offline_synced_at: офлайнаар орж ирснийг ялгах (өргөтгөл, хуучин мөрөнд null).
--   4) post_sale: 'offline' туг; record_sale энэ тугийг хасна (касс онлайн үед хориглолтыг тойрохгүй).
-- =====================================================================
alter table public.sales add column offline_synced_at timestamptz;

create or replace function app.post_sale(p jsonb, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id      uuid := (p ->> 'id')::uuid;
  v_org     uuid := (p ->> 'organization_id')::uuid;
  v_branch  uuid := (p ->> 'branch_id')::uuid;
  v_kind    public.sale_kind := coalesce(p ->> 'kind', 'sale')::public.sale_kind;
  v_sign    int := case when v_kind = 'sale' then -1 else 1 end;   -- үлдэгдэлд
  v_source  public.record_source := coalesce(p ->> 'source', 'pos')::public.record_source;
  v_sold_at timestamptz := coalesce((p ->> 'sold_at')::timestamptz, now());
  o         public.organizations%rowtype;
  v_bdate   date;
  v_sub numeric(14,2) := 0; v_disc numeric(14,2) := 0; v_vat numeric(14,2) := 0; v_ctax numeric(14,2) := 0;
  v_paid numeric(14,2);
  v_vat_rate numeric;
  v_orig    public.sales%rowtype;
  -- Офлайн касс: бараа аль хэдийн зарагдсан тул үлдэгдлээр хориглохгүй, зөрүүг тайланд харуулна
  v_offline boolean := coalesce((p ->> 'offline')::boolean, false);
  v_over    record;
  v_ctax_rate numeric;
  it jsonb; i int := 0;
  v_var record; v_factor numeric; v_base_qty numeric; v_line numeric(14,2);
  v_line_vat numeric(14,2); v_line_ctax numeric(14,2); v_cost numeric(18,4);
  comp record; v_negative text; v_dup uuid;
begin
  -- 0. Идемпотент: ижил ID (офлайн синк) эсвэл ижил гадны ID (API, импорт) дахин ирвэл давхардуулахгүй
  select s.id into v_dup from public.sales s
   where s.id = v_id
      or (p ->> 'external_id' is not null and s.integration_source_id = (p ->> 'integration_source_id')::uuid
          and s.external_id = p ->> 'external_id')
   limit 1;
  if v_dup is not null then
    return jsonb_build_object('id', v_dup, 'duplicate', true);
  end if;

  -- 1. Байгууллага
  select * into o from public.organizations where id = v_org and status = 'active';
  if not found then raise exception 'Байгууллага идэвхгүй' using errcode = 'P0001', hint = 'org.inactive'; end if;
  v_ctax_rate := coalesce((o.settings ->> 'city_tax_rate')::numeric, 0);   -- НХАТ: 0-р шатанд баталгаажуулна
  v_negative  := coalesce(o.settings ->> 'negative_stock', 'allow_flag');
  -- НӨАТ-ын хувь байгууллагын тохиргооноос (анхдагч 10%). Буруу утгыг хүлээж авахгүй.
  v_vat_rate  := coalesce((o.settings ->> 'vat_rate')::numeric, 0.10);
  if v_vat_rate < 0 or v_vat_rate > 0.5 or v_ctax_rate < 0 or v_ctax_rate > 0.1 then
    raise exception 'Татварын хувь буруу тохируулагдсан' using errcode = 'P0001', hint = 'sale.bad_tax_rate';
  end if;

  -- Буцаалт: эх баримт мөн байгууллагын, хүчинтэй борлуулалт байх ёстой
  if v_kind = 'return' and p ->> 'original_sale_id' is not null then
    select * into v_orig from public.sales s
     where s.id = (p ->> 'original_sale_id')::uuid and s.organization_id = v_org;
    if not found or v_orig.kind <> 'sale' or v_orig.status = 'voided' then
      raise exception 'Буцаах эх баримт олдсонгүй' using errcode = 'P0002', hint = 'sale.return_bad_original';
    end if;
  end if;

  -- 2. Бизнесийн өдөр: ээлжийнх, эс бөгөөс байгууллагын цагийн бүсээр
  select s.business_date into v_bdate from public.shifts s
   where s.id = (p ->> 'shift_id')::uuid and s.organization_id = v_org and s.branch_id = v_branch;
  v_bdate := coalesce(v_bdate, (v_sold_at at time zone o.timezone)::date);

  insert into public.sales (id, organization_id, branch_id, device_id, shift_id, cashier_id, kind,
                            original_sale_id, receipt_no, source, sold_at, business_date,
                            subtotal, discount_total, total, customer_tin, integration_source_id, external_id,
                            import_batch_id, created_by)
  values (v_id, v_org, v_branch, (p ->> 'device_id')::uuid, (p ->> 'shift_id')::uuid,
          (select m.id from public.memberships m where m.organization_id = v_org and m.user_id = p_actor),
          v_kind, (p ->> 'original_sale_id')::uuid, p ->> 'receipt_no', v_source, v_sold_at, v_bdate,
          0, 0, 0, p ->> 'customer_tin', (p ->> 'integration_source_id')::uuid, p ->> 'external_id',
          (p ->> 'import_batch_id')::uuid, p_actor);

  -- 3. Мөрүүд, татвар, үлдэгдэл
  for it in select * from jsonb_array_elements(p -> 'items') loop
    i := i + 1;
    select v.id, pr.vat_type, pr.city_tax_applies, pr.kind, pr.track_stock, pr.id as product_id
      into v_var
      from public.product_variants v join public.products pr on pr.id = v.product_id
     where v.id = (it ->> 'variant_id')::uuid and v.organization_id = v_org;
    if not found then raise exception 'Бараа олдсонгүй (мөр %)', i using errcode = 'P0002', hint = 'sale.item_not_found'; end if;

    v_factor := coalesce((select pu.factor from public.product_units pu
                           where pu.product_id = v_var.product_id and pu.unit_id = (it ->> 'unit_id')::uuid), 1);
    v_base_qty := (it ->> 'qty')::numeric * v_factor;
    v_line := round((it ->> 'qty')::numeric * (it ->> 'unit_price')::numeric, 2) - coalesce((it ->> 'discount_amount')::numeric, 0);

    -- Үнэ НӨАТ, НХАТ орсон: татварыг дотроос нь салгана
    v_line_vat  := case when o.is_vat_payer and v_var.vat_type = 'standard'
                        then round(v_line * v_vat_rate / (1 + v_vat_rate + case when v_var.city_tax_applies then v_ctax_rate else 0 end), 2) else 0 end;
    v_line_ctax := case when o.is_city_tax_payer and v_var.city_tax_applies
                        then round(v_line * v_ctax_rate / (1 + case when o.is_vat_payer and v_var.vat_type = 'standard' then v_vat_rate else 0 end + v_ctax_rate), 2) else 0 end;

    select sb.avg_cost into v_cost from public.stock_balances sb where sb.branch_id = v_branch and sb.variant_id = v_var.id;

    insert into public.sale_items (organization_id, branch_id, sale_id, business_date, line_no, variant_id, unit_id,
                                   qty, base_qty, unit_price, discount_amount, line_total, vat_amount,
                                   city_tax_amount, vat_type, unit_cost)
    values (v_org, v_branch, v_id, v_bdate, i, v_var.id, (it ->> 'unit_id')::uuid,
            (it ->> 'qty')::numeric, v_base_qty, (it ->> 'unit_price')::numeric,
            coalesce((it ->> 'discount_amount')::numeric, 0), v_line, v_line_vat, v_line_ctax, v_var.vat_type, v_cost);

    v_sub  := v_sub + round((it ->> 'qty')::numeric * (it ->> 'unit_price')::numeric, 2);
    v_disc := v_disc + coalesce((it ->> 'discount_amount')::numeric, 0);
    v_vat  := v_vat + v_line_vat;
    v_ctax := v_ctax + v_line_ctax;

    -- Үлдэгдэл: багц бол бүрэлдэхүүнээр, эс бөгөөс өөрөө
    for comp in
      select bc.component_variant_id as variant_id, bc.qty * v_base_qty as qty
        from public.bundle_components bc where bc.bundle_variant_id = v_var.id and v_var.kind = 'bundle'
      union all
      select v_var.id, v_base_qty where v_var.kind <> 'bundle' and v_var.track_stock
    loop
      insert into public.stock_balances as sb (organization_id, branch_id, variant_id, qty)
      values (v_org, v_branch, comp.variant_id, v_sign * comp.qty)
      on conflict (branch_id, variant_id) do update
        set qty = sb.qty + v_sign * comp.qty, updated_at = now();   -- мөрийн түгжээ: зэрэг борлуулалт атомаар

      if v_negative = 'block' and v_source = 'pos' and v_kind = 'sale' and not v_offline
         and (select qty from public.stock_balances where branch_id = v_branch and variant_id = comp.variant_id) < 0 then
        raise exception 'Үлдэгдэл хүрэлцэхгүй (мөр %)', i using errcode = 'P0003', hint = 'sale.stock_insufficient';
      end if;

      insert into public.stock_movements (organization_id, branch_id, variant_id, movement_type, qty, unit_cost,
                                          business_date, occurred_at, source_type, source_id, source_line, created_by)
      values (v_org, v_branch, comp.variant_id,
              case when v_kind = 'sale' then 'sale' else 'sale_return' end::public.movement_type,
              v_sign * comp.qty, v_cost, v_bdate, v_sold_at, 'sale', v_id, i, p_actor);
    end loop;
  end loop;

  if i = 0 then raise exception 'Баримтад бараа алга' using errcode = 'P0001', hint = 'sale.empty'; end if;

  -- Буцаалт эх баримтаас илүү гарахгүй: бараа бүрээр (өмнөх буцаалтуудыг оруулаад) зарсан тооноос хэтрэхгүй
  if v_kind = 'return' and v_orig.id is not null then
    select r.variant_id into v_over
      from (select si.variant_id, sum(si.base_qty) as qty
              from public.sale_items si join public.sales s on s.id = si.sale_id
             where s.original_sale_id = v_orig.id and s.organization_id = v_org and s.status <> 'voided'
             group by si.variant_id) r
      left join (select si.variant_id, sum(si.base_qty) as qty
                   from public.sale_items si where si.sale_id = v_orig.id
                  group by si.variant_id) o2 on o2.variant_id = r.variant_id
     where r.qty > coalesce(o2.qty, 0)
     limit 1;
    if found then
      raise exception 'Буцаалт эх баримтын тооноос их байна' using errcode = 'P0001', hint = 'sale.return_exceeds';
    end if;
  end if;

  update public.sales set subtotal = v_sub, discount_total = v_disc, total = v_sub - v_disc,
         vat_total = v_vat, city_tax_total = v_ctax,
         ebarimt_status = (case when coalesce((o.settings ->> 'ebarimt_enabled')::boolean, false) then 'pending' else 'not_required' end)::public.ebarimt_status
   where id = v_id;

  -- 4. Төлбөр: нийлбэр нь төлөх дүнтэй тэнцүү
  insert into public.sale_payments (organization_id, sale_id, method, amount, tendered, reference)
  select v_org, v_id, (x ->> 'method')::public.payment_method, (x ->> 'amount')::numeric,
         (x ->> 'tendered')::numeric, x ->> 'reference'
    from jsonb_array_elements(p -> 'payments') x;
  select coalesce(sum(amount), 0) into v_paid from public.sale_payments where sale_id = v_id;
  if v_paid <> v_sub - v_disc then
    raise exception 'Төлбөрийн дүн (%) баримтын дүнтэй (%) таарахгүй', v_paid, v_sub - v_disc using errcode = 'P0004', hint = 'sale.payment_mismatch';
  end if;

  -- 5. Нэгтгэл (дашбоард 5 секундэд)
  insert into public.daily_branch_sales as d (organization_id, branch_id, business_date, gross, discounts,
                                              returns, net, receipts, return_receipts)
  values (v_org, v_branch, v_bdate,
          case when v_kind = 'sale' then v_sub else 0 end, case when v_kind = 'sale' then v_disc else 0 end,
          case when v_kind = 'return' then v_sub - v_disc else 0 end,
          case when v_kind = 'sale' then v_sub - v_disc else -(v_sub - v_disc) end,
          case when v_kind = 'sale' then 1 else 0 end, case when v_kind = 'return' then 1 else 0 end)
  on conflict (branch_id, business_date) do update set
    gross = d.gross + excluded.gross, discounts = d.discounts + excluded.discounts,
    returns = d.returns + excluded.returns, net = d.net + excluded.net,
    receipts = d.receipts + excluded.receipts, return_receipts = d.return_receipts + excluded.return_receipts,
    updated_at = now();

  -- 6. Outbox: И-баримт (pgmq.send нь энэ транзакцийн нэг хэсэг)
  if coalesce((o.settings ->> 'ebarimt_enabled')::boolean, false) then
    insert into public.ebarimt_receipts (organization_id, branch_id, sale_id, receipt_type)
    values (v_org, v_branch, v_id, case when p ->> 'customer_tin' is null then 'B2C' else 'B2B' end);
    perform pgmq.send('ebarimt', jsonb_build_object('sale_id', v_id, 'organization_id', v_org));
  end if;
  perform pgmq.send('aggregates', jsonb_build_object('branch_id', v_branch, 'business_date', v_bdate));

  return jsonb_build_object('id', v_id, 'duplicate', false, 'total', v_sub - v_disc, 'business_date', v_bdate);
end $$;

revoke all on function app.post_sale(jsonb, uuid) from public, anon, authenticated;

-- record_sale: 'offline' тугийг хэрэглэгч өөрөө тавьж үлдэгдлийн хориглолтыг тойрохгүй
create or replace function public.record_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org    uuid := (p ->> 'organization_id')::uuid;
  v_branch uuid := (p ->> 'branch_id')::uuid;
begin
  if not app.has_permission(v_org,
       case when coalesce(p ->> 'kind', 'sale') = 'sale' then 'sales.create' else 'sales.refund' end, v_branch) then
    raise exception 'Энэ салбарт борлуулалт бүртгэх эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  if coalesce(p ->> 'source', 'pos') not in ('pos','manual') then
    raise exception 'Буруу эх сурвалж' using errcode = '22023';
  end if;
  return app.post_sale(p - 'integration_source_id' - 'import_batch_id' - 'external_id' - 'offline', (select auth.uid()));
end $$;
revoke all on function public.record_sale(jsonb) from public, anon;
grant execute on function public.record_sale(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Каталог: зөвхөн үнэтэй, архивлаагүй бараа. Бар код бүр савлагааны нэгжийн үржвэртэй.
-- ---------------------------------------------------------------------
create or replace function public.pos_catalog(p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  select b.organization_id into v_org from public.branches b where b.id = p_branch and b.archived_at is null;
  if v_org is null or not app.has_permission(v_org, 'sales.create', p_branch) then
    raise exception 'Борлуулалт хийх эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  return jsonb_build_object('branch_id', p_branch, 'at', now(),
    -- офлайн баримтын толгой
    'org', (select jsonb_build_object('name', o.display_name, 'legal_name', o.legal_name, 'registry_no', o.registry_no)
              from public.organizations o where o.id = v_org),
    'branch', (select jsonb_build_object('code', b.code, 'name', b.name, 'address', b.address_line, 'phone', b.phone)
                 from public.branches b where b.id = p_branch),
    'items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'variant_id', v.id, 'sku', v.sku,
             'label', case when coalesce(nullif(v.name, ''), pr.name) = pr.name then pr.name
                           else pr.name || ' · ' || v.name end,
             'price', pz.price,
             'barcodes', coalesce((select jsonb_agg(jsonb_build_object('code', bc.barcode, 'unit_id', bc.unit_id,
                                                                       'factor', coalesce(pu.factor, 1)))
                                     from public.barcodes bc
                                     left join public.product_units pu on pu.product_id = pr.id and pu.unit_id = bc.unit_id
                                    where bc.variant_id = v.id), '[]'))
           order by pr.name, v.sku)
      from public.product_variants v
      join public.products pr on pr.id = v.product_id and pr.archived_at is null
      cross join lateral (
        select vp.price from public.variant_prices vp
         where vp.variant_id = v.id and upper_inf(vp.valid) and lower(vp.valid) <= clock_timestamp()
           and (vp.branch_id = p_branch or vp.branch_id is null)
         order by vp.branch_id is null limit 1) pz
     where v.organization_id = v_org and v.archived_at is null), '[]'));
end $$;
revoke all on function public.pos_catalog(uuid) from public, anon;
grant execute on function public.pos_catalog(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Офлайн борлуулалт синк. p = {id, shift_id, receipt_no, sold_at, items, payments}. Зөвхөн борлуулалт
-- (буцаалтыг онлайн үед). Хөнгөлөлтийн эрх, хязгаарыг pos_checkout-тэй адил шалгана.
-- ---------------------------------------------------------------------
create or replace function public.pos_sync_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id      uuid := (p ->> 'id')::uuid;
  v_sold_at timestamptz := (p ->> 'sold_at')::timestamptz;
  v_no      text := upper(btrim(coalesce(p ->> 'receipt_no', '')));
  s         public.shifts%rowtype;
  it        jsonb;
  v_gross   numeric(14,2);
  v_disc    numeric(14,2);
  v_limit   numeric;
  v_res     jsonb;
begin
  if v_id is null then raise exception 'id заавал' using errcode = '22023', hint = 'sale.empty'; end if;
  if exists (select 1 from public.sales where id = v_id) then
    return (select jsonb_build_object('id', x.id, 'duplicate', true, 'total', x.total, 'receipt_no', x.receipt_no,
                                      'negative', '[]'::jsonb)
              from public.sales x where x.id = v_id and x.organization_id = any ((select app.org_ids())::uuid[]));
  end if;

  select * into s from public.shifts where id = (p ->> 'shift_id')::uuid;
  if not found or not app.has_permission(s.organization_id, 'sales.create', s.branch_id) then
    raise exception 'Энэ салбарт эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  if v_no !~ '^[A-Z0-9][A-Z0-9-]{2,39}$' then
    raise exception 'Баримтын дугаар буруу' using errcode = '22023', hint = 'pos.bad_offline_sale';
  end if;
  if v_sold_at is null or v_sold_at > now() + interval '5 minutes' or v_sold_at < s.opened_at - interval '5 minutes'
     or v_sold_at < now() - interval '14 days' then
    raise exception 'Борлуулсан цаг буруу' using errcode = '22023', hint = 'pos.bad_offline_sale';
  end if;

  for it in select * from jsonb_array_elements(coalesce(p -> 'items', '[]')) loop
    v_gross := round((it ->> 'qty')::numeric * (it ->> 'unit_price')::numeric, 2);
    v_disc  := coalesce((it ->> 'discount_amount')::numeric, 0);
    if v_disc < 0 or v_disc > v_gross then
      raise exception 'Хөнгөлөлт буруу' using errcode = '22023', hint = 'pos.bad_discount';
    end if;
    if v_disc > 0 then
      if not app.has_permission(s.organization_id, 'sales.discount', s.branch_id) then
        raise exception 'Хөнгөлөлт өгөх эрхгүй' using errcode = '42501', hint = 'pos.discount_forbidden';
      end if;
      v_limit := app.permission_limit(s.organization_id, 'sales.discount', s.branch_id, 'max_pct');
      if v_limit is not null and v_gross > 0 and v_disc * 100 > v_limit * v_gross then
        raise exception 'Хөнгөлөлт эрхийн хязгаараас их' using errcode = 'P0001', hint = 'pos.discount_limit';
      end if;
    end if;
  end loop;

  v_res := app.post_sale(jsonb_build_object(
    'id', v_id, 'organization_id', s.organization_id, 'branch_id', s.branch_id, 'device_id', s.device_id,
    'shift_id', s.id, 'kind', 'sale', 'receipt_no', v_no, 'source', 'pos', 'offline', true,
    'sold_at', v_sold_at, 'customer_tin', nullif(p ->> 'customer_tin', ''),
    'items', p -> 'items', 'payments', p -> 'payments'), (select auth.uid()));
  update public.sales set offline_synced_at = now() where id = v_id;
  update public.devices set last_seen_at = now() where id = s.device_id;

  return v_res || jsonb_build_object('receipt_no', v_no, 'negative', coalesce((
    select jsonb_agg(jsonb_build_object('variant_id', sb.variant_id, 'qty', sb.qty))
      from public.stock_balances sb
     where sb.branch_id = s.branch_id and sb.qty < 0
       and sb.variant_id in (select (x ->> 'variant_id')::uuid from jsonb_array_elements(p -> 'items') x)), '[]'));
end $$;
revoke all on function public.pos_sync_sale(jsonb) from public, anon;
grant execute on function public.pos_sync_sale(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Офлайн синкийн тайлан: сүүлийн p_days хоногт офлайнаар орж ирсэн борлуулалт, тэдгээрийн бараанаас
-- одоо сөрөг үлдэгдэлтэй нь (тооллого, орлогоор засах). Хэрэглэгчийн харж болох салбаруудаар.
-- ---------------------------------------------------------------------
create or replace function public.pos_offline_report(p_org uuid, p_days int default 7) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 90));
begin
  if not (app.has_permission(p_org, 'sales.create') or app.has_permission(p_org, 'stock.view')
          or exists (select 1 from public.branches b where b.organization_id = p_org
                       and (app.has_permission(p_org, 'sales.create', b.id) or app.has_permission(p_org, 'stock.view', b.id)))) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  return jsonb_build_object(
    'sales', coalesce((
      select jsonb_agg(jsonb_build_object('branch', b.code || ' · ' || b.name, 'count', x.n, 'total', x.total)
                       order by b.code)
        from (select s.branch_id, count(*) as n, sum(s.total) as total from public.sales s
               where s.organization_id = p_org and s.offline_synced_at >= v_since and s.status <> 'voided'
               group by s.branch_id) x
        join public.branches b on b.id = x.branch_id
       where app.has_permission(p_org, 'sales.create', b.id) or app.has_permission(p_org, 'stock.view', b.id)), '[]'),
    'negative', coalesce((
      select jsonb_agg(jsonb_build_object('branch', b.code || ' · ' || b.name, 'sku', v.sku,
                                          'name', pr.name, 'qty', sb.qty) order by b.code, pr.name)
        from public.stock_balances sb
        join public.branches b on b.id = sb.branch_id
        join public.product_variants v on v.id = sb.variant_id
        join public.products pr on pr.id = v.product_id
       where sb.organization_id = p_org and sb.qty < 0
         and (app.has_permission(p_org, 'sales.create', b.id) or app.has_permission(p_org, 'stock.view', b.id))
         and exists (select 1 from public.sale_items si join public.sales s on s.id = si.sale_id
                      where s.offline_synced_at >= v_since and s.branch_id = sb.branch_id
                        and si.variant_id = sb.variant_id)), '[]'));
end $$;
revoke all on function public.pos_offline_report(uuid, int) from public, anon;
grant execute on function public.pos_offline_report(uuid, int) to authenticated;
