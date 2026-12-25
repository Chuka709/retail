-- =====================================================================
-- 1.9: /api/v1/sales-ийн хүсэлтийн хязгаар. Түлхүүр бүрт минутад settings.api_rate_per_minute
-- (анхдагч 600). Хэтэрвэл api.rate_limited → HTTP 429. Тоолуур нь минутын цонхоор, хуучныг
-- api_ingest_sale өөрөө цэвэрлэнэ (тусдаа cron хэрэггүй).
-- =====================================================================
create table public.api_rate_counters (
  organization_id  uuid not null references public.organizations(id),
  id               uuid not null default gen_random_uuid(),
  api_key_id       uuid not null references public.api_keys(id),
  window_start     timestamptz not null,
  hits             int not null default 0,
  primary key (api_key_id, window_start),
  unique (organization_id, id)
);
-- Зөвхөн security definer функц бичиж уншина; хэрэглэгчид харагдахгүй.
alter table public.api_rate_counters enable row level security;
revoke all on public.api_rate_counters from public, anon, authenticated;

create or replace function app.api_rate_hit(p_key public.api_keys) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := date_trunc('minute', now());
  v_limit  int;
  v_hits   int;
begin
  select coalesce((o.settings ->> 'api_rate_per_minute')::int, 600) into v_limit
    from public.organizations o where o.id = p_key.organization_id;
  insert into public.api_rate_counters as c (organization_id, api_key_id, window_start, hits)
  values (p_key.organization_id, p_key.id, v_window, 1)
  on conflict (api_key_id, window_start) do update set hits = c.hits + 1
  returning hits into v_hits;
  if v_hits = 1 then   -- шинэ цонх: өмнөх цонхнуудыг устгана (тоолуур, санхүүгийн мөр биш)
    delete from public.api_rate_counters where api_key_id = p_key.id and window_start < v_window;
  end if;
  if v_hits > v_limit then
    raise exception 'Хүсэлт хэт олон (минутад %)', v_limit using errcode = 'P0001', hint = 'api.rate_limited';
  end if;
end $$;
revoke all on function app.api_rate_hit(public.api_keys) from public, anon, authenticated;

-- api_ingest_sale: түлхүүр шалгасны дараа хязгаар (өмнөх 20261223000100-ийг орлоно)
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
  perform app.api_rate_hit(k);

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
