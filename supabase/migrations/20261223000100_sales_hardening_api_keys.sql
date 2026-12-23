-- =====================================================================
-- 1.9 Бэхжүүлэлт (1А ба 1Б хоёуланд):
--   1) post_sale: НӨАТ-ын хувь тохиргооноос, буцаалт эх баримтаас хэтрэхгүй, эх баримт хүчинтэй байх.
--   2) Гадны POS-ын API түлхүүр: үүсгэх, жагсаах, хүчингүй болгох (integrations.manage).
--   3) api_ingest_sale: /api/v1/sales нь түлхүүрийн sha256-аар дуудна (service_role). Түлхүүр өөрөө
--      DB-д хэзээ ч ирэхгүй; бар код / SKU / салбарын кодоор манай ID-г олно.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Борлуулалтын дотоод функц (өмнөх 20261214001100-ийг орлоно)
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 2. API түлхүүр
-- ---------------------------------------------------------------------
-- Нэг эх сурвалжид нэг идэвхтэй түлхүүр гэсэн хязгаар тавихгүй: түлхүүр солихдоо шинийг үүсгээд хуучныг хүчингүй болгоно.
create index if not exists api_keys_org on public.api_keys (organization_id);

-- p = {name, branch_id?, expires_at?}. Түлхүүрийг нэг л удаа буцаана; DB-д зөвхөн sha256.
create or replace function public.create_api_key(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name    text := btrim(coalesce(p ->> 'name', ''));
  v_branch  uuid := nullif(p ->> 'branch_id', '')::uuid;
  v_expires timestamptz := nullif(p ->> 'expires_at', '')::timestamptz;
  v_secret  text := encode(extensions.gen_random_bytes(24), 'hex');
  v_key     text;
  v_src     uuid;
  v_id      uuid;
begin
  if not app.has_permission(p_org, 'integrations.manage') then
    raise exception 'Интеграци удирдах эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'Нэр буруу' using errcode = '22023', hint = 'api.bad_name';
  end if;
  if v_branch is not null and not exists (select 1 from public.branches b
                                           where b.id = v_branch and b.organization_id = p_org and b.archived_at is null) then
    raise exception 'Салбар олдсонгүй' using errcode = '22023', hint = 'api.bad_branch';
  end if;
  if v_expires is not null and v_expires <= now() then
    raise exception 'Дуусах хугацаа өнгөрсөн' using errcode = '22023', hint = 'api.bad_expiry';
  end if;

  v_key := 'rtl_' || v_secret;
  insert into public.integration_sources (organization_id, branch_id, kind, name)
  values (p_org, v_branch, 'api_push', v_name) returning id into v_src;
  insert into public.api_keys (organization_id, source_id, name, key_prefix, key_hash, scopes, branch_ids,
                               expires_at, created_by)
  values (p_org, v_src, v_name, left(v_key, 12), encode(extensions.digest(v_key, 'sha256'), 'hex'),
          array['sales:write'], case when v_branch is null then null else array[v_branch] end,
          v_expires, (select auth.uid()))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'source_id', v_src, 'key', v_key, 'prefix', left(v_key, 12));
end $$;
revoke all on function public.create_api_key(uuid, jsonb) from public, anon;
grant execute on function public.create_api_key(uuid, jsonb) to authenticated;

create or replace function public.revoke_api_key(p_key_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k public.api_keys%rowtype;
begin
  select * into k from public.api_keys where id = p_key_id;
  if not found or not app.has_permission(k.organization_id, 'integrations.manage') then
    raise exception 'Интеграци удирдах эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  if k.revoked_at is null then
    update public.api_keys set revoked_at = now() where id = p_key_id;
    update public.integration_sources set is_active = false
     where id = k.source_id
       and not exists (select 1 from public.api_keys x where x.source_id = k.source_id and x.id <> k.id
                         and x.revoked_at is null);
  end if;
end $$;
revoke all on function public.revoke_api_key(uuid) from public, anon;
grant execute on function public.revoke_api_key(uuid) to authenticated;

-- api_keys-ийг уншихад integrations.manage хэрэгтэй (жагсаалтад hash багана аль хэдийн нуугдсан).
drop policy if exists api_keys_read on public.api_keys;
create policy api_keys_read on public.api_keys for select to authenticated
  using (organization_id = any ((select app.org_ids())::uuid[])
         and app.has_permission(organization_id, 'integrations.manage'));

-- ---------------------------------------------------------------------
-- 3. Гадны POS-ын борлуулалт (1А): /api/v1/sales → api_ingest_sale(sha256(key), body)
-- ---------------------------------------------------------------------
-- body = {external_id, branch_code | branch_id, sold_at?, kind? ('sale'|'return'), original_external_id?,
--         receipt_no?, customer_tin?,
--         items:[{barcode | sku | variant_id, qty, unit_price, discount_amount?}],
--         payments?:[{method, amount, reference?}]}  — payments байхгүй бол нэг 'other' төлбөр.
create or replace function public.api_ingest_sale(p_key_hash text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k        public.api_keys%rowtype;
  v_branch uuid;
  v_kind   text := coalesce(p ->> 'kind', 'sale');
  v_orig   uuid;
  it       jsonb;
  v_var    uuid;
  v_unit   uuid;
  v_items  jsonb := '[]'::jsonb;
  v_total  numeric(14,2) := 0;
  n        int := 0;
begin
  select * into k from public.api_keys where key_hash = p_key_hash;
  if not found or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    raise exception 'API түлхүүр буруу' using errcode = '28000', hint = 'api.key_invalid';
  end if;
  if not ('sales:write' = any (k.scopes)) then
    raise exception 'Түлхүүрт эрх алга' using errcode = '42501', hint = 'api.scope';
  end if;

  if coalesce(btrim(p ->> 'external_id'), '') = '' or char_length(p ->> 'external_id') > 100 then
    raise exception 'external_id заавал' using errcode = '22023', hint = 'api.bad_external_id';
  end if;
  if v_kind not in ('sale', 'return') then
    raise exception 'kind буруу' using errcode = '22023', hint = 'api.bad_kind';
  end if;

  select b.id into v_branch from public.branches b
   where b.organization_id = k.organization_id and b.archived_at is null
     and (b.id::text = p ->> 'branch_id' or b.code = upper(p ->> 'branch_code'))
   limit 1;
  if v_branch is null then
    raise exception 'Салбар олдсонгүй' using errcode = '22023', hint = 'api.bad_branch';
  end if;
  if k.branch_ids is not null and not (v_branch = any (k.branch_ids)) then
    raise exception 'Энэ салбарт түлхүүр хамаарахгүй' using errcode = '42501', hint = 'api.branch_forbidden';
  end if;

  if v_kind = 'return' and p ->> 'original_external_id' is not null then
    select s.id into v_orig from public.sales s
     where s.integration_source_id = k.source_id and s.external_id = p ->> 'original_external_id';
    if v_orig is null then
      raise exception 'Буцаах эх баримт олдсонгүй' using errcode = 'P0002', hint = 'sale.return_bad_original';
    end if;
  end if;

  if jsonb_typeof(p -> 'items') <> 'array' or jsonb_array_length(p -> 'items') not between 1 and 500 then
    raise exception 'items буруу' using errcode = '22023', hint = 'sale.empty';
  end if;
  for it in select * from jsonb_array_elements(p -> 'items') loop
    n := n + 1;
    -- Эрэмбэ: variant_id → бар код (савлагааны нэгжтэй байж болно) → SKU
    v_var := null; v_unit := null;
    if it ->> 'variant_id' is not null then
      select v.id into v_var from public.product_variants v
       where v.organization_id = k.organization_id and v.archived_at is null and v.id::text = it ->> 'variant_id';
    elsif it ->> 'barcode' is not null then
      select bc.variant_id, bc.unit_id into v_var, v_unit from public.barcodes bc
        join public.product_variants v on v.id = bc.variant_id and v.archived_at is null
       where bc.organization_id = k.organization_id and bc.barcode = it ->> 'barcode';
    elsif it ->> 'sku' is not null then
      select v.id into v_var from public.product_variants v
       where v.organization_id = k.organization_id and v.archived_at is null and v.sku = it ->> 'sku';
    end if;
    if v_var is null then
      raise exception 'Бараа олдсонгүй (мөр %)', n using errcode = 'P0002', hint = 'sale.item_not_found';
    end if;
    if (it ->> 'qty') !~ '^\d{1,9}(\.\d{1,3})?$' or (it ->> 'qty')::numeric <= 0
       or (it ->> 'unit_price') !~ '^\d{1,12}(\.\d{1,2})?$'
       or coalesce(it ->> 'discount_amount', '0') !~ '^\d{1,12}(\.\d{1,2})?$' then
      raise exception 'Мөрийн тоо, үнэ буруу (мөр %)', n using errcode = '22023', hint = 'api.bad_line';
    end if;
    v_items := v_items || jsonb_build_object('variant_id', v_var, 'unit_id', v_unit, 'qty', it ->> 'qty',
                                             'unit_price', it ->> 'unit_price',
                                             'discount_amount', coalesce(it ->> 'discount_amount', '0'));
    v_total := v_total + round((it ->> 'qty')::numeric * (it ->> 'unit_price')::numeric, 2)
                       - coalesce((it ->> 'discount_amount')::numeric, 0);
  end loop;

  -- Мөр тасалж үзэхгүй: last_used_at минутад нэг л удаа бичнэ
  update public.api_keys set last_used_at = now()
   where id = k.id and (last_used_at is null or last_used_at < now() - interval '1 minute');
  update public.integration_sources set last_synced_at = now()
   where id = k.source_id and (last_synced_at is null or last_synced_at < now() - interval '1 minute');

  return public.ingest_sale(k.source_id, jsonb_build_object(
    'id', app.uuid_v7(),
    'organization_id', k.organization_id,
    'branch_id', v_branch,
    'kind', v_kind,
    'original_sale_id', v_orig,
    'external_id', p ->> 'external_id',
    'receipt_no', nullif(left(p ->> 'receipt_no', 64), ''),
    'sold_at', coalesce(p ->> 'sold_at', now()::text),
    'customer_tin', nullif(p ->> 'customer_tin', ''),
    'items', v_items,
    'payments', coalesce(p -> 'payments',
                         jsonb_build_array(jsonb_build_object('method', 'other', 'amount', v_total)))));
end $$;
revoke all on function public.api_ingest_sale(text, jsonb) from public, anon, authenticated;
grant execute on function public.api_ingest_sale(text, jsonb) to service_role;
