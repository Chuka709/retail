-- =====================================================================
-- 15. Гол RPC: борлуулалт бүртгэх (онлайн ба офлайн синк хоёуланд)
-- Алдаа бүр `hint`-д тогтвортой түлхүүртэй (sale.stock_insufficient гэх мэт). UI нь түлхүүрээр i18n мессеж
-- харуулна; монгол `message` нь зөвхөн лог, нөөц.
-- =====================================================================
-- p = {id, organization_id, branch_id, device_id, shift_id, kind, original_sale_id, receipt_no,
--      sold_at, source, customer_tin,
--      items:[{variant_id, unit_id, qty, unit_price, discount_amount}],
--      payments:[{method, amount, tendered, reference}]}
-- Дотоод: эрх шалгахгүй. Зөвхөн доорх хоёр нүүр (record_sale, ingest_sale) дуудна.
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
  v_vat_rate numeric := 0.10;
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

      if v_negative = 'block' and v_source = 'pos' and v_kind = 'sale'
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

-- Нүүр 1: нэвтэрсэн хэрэглэгч (POS, гар оруулга, офлайн синк)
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
  return app.post_sale(p - 'integration_source_id' - 'import_batch_id' - 'external_id', (select auth.uid()));
end $$;
revoke all on function public.record_sale(jsonb) from public, anon;
grant execute on function public.record_sale(jsonb) to authenticated;

-- Нүүр 2: гадны POS (1А). Next.js-ийн /api/v1 нь API түлхүүрийг шалгасны дараа service_role-оор дуудна.
create or replace function public.ingest_sale(p_source_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_src public.integration_sources%rowtype;
begin
  select * into v_src from public.integration_sources where id = p_source_id and is_active;
  if not found then raise exception 'Эх сурвалж идэвхгүй' using errcode = '42501'; end if;
  if v_src.organization_id <> (p ->> 'organization_id')::uuid
     or (v_src.branch_id is not null and v_src.branch_id <> (p ->> 'branch_id')::uuid) then
    raise exception 'Эх сурвалж энэ салбарт хамаарахгүй' using errcode = '42501';
  end if;
  if p ->> 'external_id' is null then raise exception 'external_id заавал' using errcode = '22023'; end if;
  return app.post_sale(p || jsonb_build_object('integration_source_id', p_source_id, 'source', 'api'), null);
end $$;
revoke all on function public.ingest_sale(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_sale(uuid, jsonb) to service_role;
