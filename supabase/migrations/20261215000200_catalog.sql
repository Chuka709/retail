-- =====================================================================
-- 19. Каталог (1.4-р давталт)
-- Хүснэгтүүд 20261214000400-д бий. Энд: баганын эрх, ангиллын модны хамгаалалт, хайлт,
-- бараа хадгалах RPC (бараа + хувилбар + бар код + нэгж + үнэ нэг транзакцаар), үнийн түүх.
-- Үнэ: variant_prices-ийг клиент шууд бичихгүй (түүх өөрчлөгдөхгүй) — зөвхөн RPC.
-- Өртөг каталогт байхгүй; үлдэгдэл, борлуулалтын өртгийн багана 001000-д нуугдсан хэвээр.
-- Өргөтгөх migration: хуучин багана, функц устгахгүй.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 19.1 Баганын эрх. organization_id, id, search_text, created_by-г клиент өөрчлөхгүй.
-- ---------------------------------------------------------------------
revoke update on public.products from authenticated;
grant update (category_id, brand_id, name, kind, base_unit_id, vat_type, city_tax_applies, classification_code,
              description, image_path, track_stock, archived_at)
  on public.products to authenticated;

revoke update on public.product_variants from authenticated;
grant update (sku, name, attributes, is_default, archived_at) on public.product_variants to authenticated;

revoke update on public.barcodes from authenticated;              -- бар кодыг солихгүй, RPC устгаж нэмнэ

revoke update on public.categories from authenticated;
grant update (parent_id, name, sort_order, archived_at) on public.categories to authenticated;

revoke update on public.brands from authenticated;
grant update (name, archived_at) on public.brands to authenticated;

revoke update on public.units from authenticated;
grant update (name, allows_fraction) on public.units to authenticated;   -- код (ш, кг) өөрчлөгдөхгүй

-- Үнийн түүх: зөвхөн set_variant_price / upsert_product.
revoke insert, update, delete on public.variant_prices from authenticated;

-- ---------------------------------------------------------------------
-- 19.2 Индексүүд
-- ---------------------------------------------------------------------
-- Ах дүү ангиллын нэр давтагдахгүй (архивласныг тооцохгүй).
create unique index if not exists categories_sibling_name_uq on public.categories
  (organization_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where archived_at is null;
-- SKU-г том жижиг үсэг ялгахгүй хайна.
create index if not exists product_variants_sku_lower_idx on public.product_variants (organization_id, lower(sku));
-- Жагсаалт: байгууллагын идэвхтэй бараа нэрээр.
create index if not exists products_org_active_idx on public.products (organization_id) where archived_at is null;
-- Барааны үнийн түүх (хуудсанд сүүлийн N мөр).
create index if not exists variant_prices_variant_created_idx on public.variant_prices (variant_id, created_at desc);

-- ---------------------------------------------------------------------
-- 19.3 Ангиллын мод: давталтгүй, 4-өөс гүнзгий биш (03 §3.4).
-- Invoker эрхээр ажиллана — RLS-ээр зөвхөн өөрийн байгууллагын мөрийг уншина.
-- ---------------------------------------------------------------------
create or replace function app.categories_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_depth  int := 1;
  v_cur    uuid := new.parent_id;
  v_height int := 0;
begin
  if length(btrim(new.name)) not between 1 and 60 then
    raise exception 'Ангиллын нэр буруу' using errcode = '22023', hint = 'catalog.bad_name';
  end if;
  while v_cur is not null loop
    if v_cur = new.id then
      raise exception 'Ангилал өөрийн дэд ангилалд орохгүй' using errcode = '22023', hint = 'catalog.category_cycle';
    end if;
    v_depth := v_depth + 1;
    select c.parent_id into v_cur from public.categories c where c.id = v_cur;
  end loop;
  if tg_op = 'UPDATE' and new.parent_id is distinct from old.parent_id then
    with recursive sub as (
      select c.id, 0 as lvl from public.categories c where c.parent_id = new.id
      union all
      select c.id, sub.lvl + 1 from public.categories c join sub on c.parent_id = sub.id where sub.lvl < 5
    ) select coalesce(max(lvl) + 1, 0) into v_height from sub;
  end if;
  if v_depth + v_height > 4 then
    raise exception 'Ангилал 4 түвшнээс гүнзгий байж болохгүй' using errcode = '22023', hint = 'catalog.category_depth';
  end if;
  return new;
end $$;
drop trigger if exists categories_guard on public.categories;
create trigger categories_guard before insert or update of parent_id, name on public.categories
  for each row execute function app.categories_guard();

-- ---------------------------------------------------------------------
-- 19.4 Хайлтын түлхүүр: кирилл → латин галиг (search_norm), «tsamts» = «цамц».
-- ---------------------------------------------------------------------
create or replace function app.search_key(p text) returns text
language sql stable parallel safe set search_path = '' as $$
  select btrim(app.search_norm(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, ''))));
$$;

-- LIKE-ийн тусгай тэмдэгтийг escape хийх.
create or replace function app.like_escape(p text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select replace(replace(replace(p, '\', '\\'), '%', '\%'), '_', '\_');
$$;

-- ---------------------------------------------------------------------
-- 19.5 Барааны жагсаалт + хайлт. Invoker: RLS (байгууллагын гишүүн) хамгаална.
-- p = {q?, category_id?, brand_id?, archived?: bool, limit? (≤100), offset?}
-- Хуудаслалт: count(*) хийхгүй, limit+1 мөр уншиж has_more буцаана (ачаалал бага).
-- Хайлт: нэрний үг бүр (галиг, trigram индекс) ∪ SKU (яг) ∪ бар код (яг).
-- ---------------------------------------------------------------------
create or replace function public.search_products(p_org uuid, p jsonb default '{}') returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_raw    text := btrim(coalesce(p ->> 'q', ''));
  v_key    text := app.search_key(left(v_raw, 100));
  v_words  text[] := (select array_agg(w order by length(w) desc) from (
                        select distinct w from unnest(string_to_array(v_key, ' ')) w where w <> '' limit 5) s);
  v_cat    uuid := nullif(p ->> 'category_id', '')::uuid;
  v_brand  uuid := nullif(p ->> 'brand_id', '')::uuid;
  v_arch   boolean := coalesce((p ->> 'archived')::boolean, false);
  v_limit  int := least(greatest(coalesce((p ->> 'limit')::int, 50), 1), 100);
  v_offset int := least(greatest(coalesce((p ->> 'offset')::int, 0), 0), 100000);
  v_rows   jsonb;
begin
  with recursive cats as (
    select c.id from public.categories c where c.id = v_cat and c.organization_id = p_org
    union all
    select c.id from public.categories c join cats on c.parent_id = cats.id
  ),
  hits as (
    -- Үг бүр (дараалал хамаагүй): «хар цамц» → «Цамц хар». Эхний үг trigram индексээр, бусад нь шүүлтүүр.
    select pr.id from public.products pr
     where pr.organization_id = p_org and v_words[1] is not null
       and pr.search_text like '%' || app.like_escape(v_words[1]) || '%'
       and pr.search_text like all (array(select '%' || app.like_escape(w) || '%' from unnest(v_words) w))
    union
    select v.product_id from public.product_variants v
     where v.organization_id = p_org and v_raw <> '' and lower(v.sku) = lower(v_raw)
    union
    select v.product_id from public.barcodes b join public.product_variants v on v.id = b.variant_id
     where b.organization_id = p_org and v_raw <> '' and b.barcode = v_raw
  ),
  page as (
    select pr.id, pr.name, pr.kind, pr.category_id, pr.brand_id, pr.archived_at
      from public.products pr
     where pr.organization_id = p_org
       and (v_arch = (pr.archived_at is not null))
       and (v_raw = '' or pr.id in (select id from hits))
       and (v_cat is null or pr.category_id in (select id from cats))
       and (v_brand is null or pr.brand_id = v_brand)
     order by pr.name collate "mn-x-icu", pr.id
     limit v_limit + 1 offset v_offset
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', pg.id, 'name', pg.name, 'kind', pg.kind, 'category_id', pg.category_id,
           'brand_id', pg.brand_id, 'archived_at', pg.archived_at,
           'variant_count', vs.cnt, 'sku', vs.sku, 'barcode', vs.barcode,
           'price_min', pz.pmin, 'price_max', pz.pmax)
         order by pg.name collate "mn-x-icu", pg.id), '[]'::jsonb)
    into v_rows
    from page pg
    cross join lateral (
      select count(*)::int as cnt,
             (array_agg(v.sku order by v.is_default desc, v.created_at))[1] as sku,
             (select b.barcode from public.barcodes b
               where b.variant_id = (array_agg(v.id order by v.is_default desc, v.created_at))[1]
               order by b.created_at limit 1) as barcode
        from public.product_variants v
       where v.product_id = pg.id and v.archived_at is null
    ) vs
    cross join lateral (
      select min(vp.price) as pmin, max(vp.price) as pmax
        from public.variant_prices vp join public.product_variants v on v.id = vp.variant_id
       where v.product_id = pg.id and v.archived_at is null and vp.branch_id is null
         and upper_inf(vp.valid) and lower(vp.valid) <= clock_timestamp()
    ) pz;

  return jsonb_build_object(
    'items', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
               select x from jsonb_array_elements(v_rows) with ordinality t(x, n) where n <= v_limit) s),
    'has_more', jsonb_array_length(v_rows) > v_limit);
end $$;
revoke all on function public.search_products(uuid, jsonb) from public, anon;
grant execute on function public.search_products(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 19.6 Үнэ тогтоох (дотоод). Одоогийн нээлттэй мөрийг хааж шинийг нээнэ — түүх хадгалагдана.
-- p_price null = салбарын тусгай үнийг хасах (үндсэн үнэ үйлчилнэ). Ижил үнэ бол юу ч хийхгүй.
-- ---------------------------------------------------------------------
create or replace function app.set_price(p_org uuid, p_variant uuid, p_branch uuid, p_price numeric, p_actor uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_cur public.variant_prices;
begin
  if p_price is not null and (p_price < 0 or p_price > 999999999999.99 or p_price <> round(p_price, 2)) then
    raise exception 'Үнэ буруу' using errcode = '22023', hint = 'catalog.bad_price';
  end if;
  -- Нэг хувилбарын үнийг зэрэг өөрчлөхөд дараалуулна.
  perform 1 from public.product_variants v where v.id = p_variant and v.organization_id = p_org for update;
  if not found then
    raise exception 'Хувилбар олдсонгүй' using errcode = '22023', hint = 'catalog.bad_variant';
  end if;
  select * into v_cur from public.variant_prices vp
   where vp.variant_id = p_variant and vp.branch_id is not distinct from p_branch and upper_inf(vp.valid)
   order by lower(vp.valid) desc limit 1;
  if v_cur.id is not null and v_cur.price = p_price then return false; end if;
  if v_cur.id is null and p_price is null then return false; end if;
  if v_cur.id is not null then
    if lower(v_cur.valid) >= v_now then
      -- Яг одоо (нэг транзакцад) тавьсан мөр: түүхэнд хоосон хугацаа үлдээхгүйгээр солино.
      delete from public.variant_prices where id = v_cur.id;
    else
      update public.variant_prices set valid = tstzrange(lower(valid), v_now, '[)') where id = v_cur.id;
    end if;
  end if;
  if p_price is not null then
    insert into public.variant_prices (organization_id, variant_id, branch_id, price, valid, created_by)
    values (p_org, p_variant, p_branch, p_price, tstzrange(v_now, null, '[)'), p_actor);
  end if;
  return true;
end $$;
revoke all on function app.set_price(uuid, uuid, uuid, numeric, uuid) from public, anon, authenticated;

-- p = {variant_id, branch_id?, price: "12500.00" | null}
create or replace function public.set_variant_price(p_org uuid, p jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := (select auth.uid());
  v_variant uuid;
  v_branch  uuid;
  v_price   numeric;
begin
  v_variant := nullif(p ->> 'variant_id', '')::uuid;
  v_branch  := nullif(p ->> 'branch_id', '')::uuid;
  v_price   := nullif(p ->> 'price', '')::numeric;
  if v_uid is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  if v_branch is not null and not exists (select 1 from public.branches b where b.id = v_branch and b.organization_id = p_org) then
    raise exception 'Салбар олдсонгүй' using errcode = '22023', hint = 'catalog.bad_branch';
  end if;
  if not app.has_permission(p_org, 'price.update', v_branch) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  if v_branch is null and v_price is null then
    raise exception 'Үндсэн үнийг хасахгүй' using errcode = '22023', hint = 'catalog.bad_price';
  end if;
  return app.set_price(p_org, v_variant, v_branch, v_price, v_uid);
exception when invalid_text_representation then
  raise exception 'Үнэ буруу' using errcode = '22023', hint = 'catalog.bad_price';
end $$;
revoke all on function public.set_variant_price(uuid, jsonb) from public, anon;
grant execute on function public.set_variant_price(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 19.7 Бараа хадгалах: бараа + хувилбар + бар код + савлагааны нэгж + үндсэн үнэ, нэг транзакц.
-- p = {id?, name, kind: goods|service, category_id?, brand_id?, base_unit_id, vat_type, city_tax_applies,
--      classification_code?, description?, track_stock,
--      variants: [{id?, sku?, name?, attributes?: {}, barcodes?: [text], price?: "12500.00"}],   -- эхнийх нь үндсэн
--      units?: [{unit_id, factor}]}
-- Ачаалалд жагсаагүй хуучин хувилбарыг архивлана (борлуулалтын түүх хэвээр), бар кодыг нь чөлөөлнө.
-- Үнэ өөрчлөх бол price.update эрх нэмж шаардана.
-- ---------------------------------------------------------------------
create or replace function public.upsert_product(p_org uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid       uuid := (select auth.uid());
  v_id        uuid;
  v_name      text := btrim(coalesce(p ->> 'name', ''));
  v_kind      public.product_kind;
  v_unit      uuid;
  v_cat       uuid;
  v_brand     uuid;
  v_can_price boolean;
  v_variants  jsonb := coalesce(p -> 'variants', '[]'::jsonb);
  v_keep      uuid[] := '{}';
  v_var       jsonb;
  v_vid       uuid;
  v_sku       text;
  v_bc        text;
  v_price     numeric;
  v_i         int := 0;
  v_cname     text;
begin
  if v_uid is null then raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required'; end if;
  v_id    := nullif(p ->> 'id', '')::uuid;
  v_kind  := coalesce(nullif(p ->> 'kind', ''), 'goods')::public.product_kind;
  v_unit  := nullif(p ->> 'base_unit_id', '')::uuid;
  v_cat   := nullif(p ->> 'category_id', '')::uuid;
  v_brand := nullif(p ->> 'brand_id', '')::uuid;
  if not app.has_permission(p_org, 'catalog.manage') then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  v_can_price := app.has_permission(p_org, 'price.update');

  if length(v_name) not between 1 and 200 then
    raise exception 'Нэр буруу' using errcode = '22023', hint = 'catalog.bad_name';
  end if;
  if v_kind not in ('goods', 'service') then
    raise exception 'Төрөл буруу' using errcode = '22023', hint = 'catalog.bad_kind';
  end if;
  if not exists (select 1 from public.units u where u.id = v_unit and u.organization_id = p_org) then
    raise exception 'Нэгж буруу' using errcode = '22023', hint = 'catalog.bad_unit';
  end if;
  if v_cat is not null and not exists (select 1 from public.categories c where c.id = v_cat and c.organization_id = p_org) then
    raise exception 'Ангилал буруу' using errcode = '22023', hint = 'catalog.bad_category';
  end if;
  if v_brand is not null and not exists (select 1 from public.brands b where b.id = v_brand and b.organization_id = p_org) then
    raise exception 'Брэнд буруу' using errcode = '22023', hint = 'catalog.bad_brand';
  end if;
  if jsonb_typeof(v_variants) <> 'array' or jsonb_array_length(v_variants) not between 1 and 100 then
    raise exception 'Хувилбар 1–100' using errcode = '22023', hint = 'catalog.bad_variants';
  end if;

  if v_id is null then
    v_id := app.uuid_v7();
    insert into public.products (id, organization_id, name, kind, category_id, brand_id, base_unit_id, vat_type,
                                 city_tax_applies, classification_code, description, track_stock, created_by)
    values (v_id, p_org, v_name, v_kind, v_cat, v_brand, v_unit,
            coalesce(nullif(p ->> 'vat_type', ''), 'standard')::public.vat_type,
            coalesce((p ->> 'city_tax_applies')::boolean, false),
            nullif(btrim(coalesce(p ->> 'classification_code', '')), ''),
            nullif(btrim(coalesce(p ->> 'description', '')), ''),
            v_kind = 'goods' and coalesce((p ->> 'track_stock')::boolean, true), v_uid);
  else
    update public.products set
      name = v_name, kind = v_kind, category_id = v_cat, brand_id = v_brand, base_unit_id = v_unit,
      vat_type = coalesce(nullif(p ->> 'vat_type', ''), 'standard')::public.vat_type,
      city_tax_applies = coalesce((p ->> 'city_tax_applies')::boolean, false),
      classification_code = nullif(btrim(coalesce(p ->> 'classification_code', '')), ''),
      description = nullif(btrim(coalesce(p ->> 'description', '')), ''),
      track_stock = v_kind = 'goods' and coalesce((p ->> 'track_stock')::boolean, true)
    where id = v_id and organization_id = p_org;
    if not found then
      raise exception 'Бараа олдсонгүй' using errcode = '22023', hint = 'catalog.not_found';
    end if;
  end if;

  -- Хувилбарууд. Үндсэн тэмдгийг эхлээд арилгана (нэг үндсэн хувилбартай unique индекс).
  update public.product_variants set is_default = false where product_id = v_id and is_default;
  for v_var in select value from jsonb_array_elements(v_variants) loop
    v_i := v_i + 1;
    v_vid := nullif(v_var ->> 'id', '')::uuid;
    v_sku := upper(btrim(coalesce(v_var ->> 'sku', '')));
    if v_sku = '' then
      v_sku := 'P' || upper(substr(replace(app.uuid_v7()::text, '-', ''), 21, 8));
    end if;
    if v_sku !~ '^[A-Z0-9][A-Z0-9._\-/]{0,39}$' then
      raise exception 'SKU буруу' using errcode = '22023', hint = 'catalog.bad_sku';
    end if;
    if v_vid is not null then
      update public.product_variants set sku = v_sku, name = nullif(btrim(coalesce(v_var ->> 'name', '')), ''),
             attributes = coalesce(v_var -> 'attributes', '{}'::jsonb), is_default = (v_i = 1), archived_at = null
       where id = v_vid and product_id = v_id and organization_id = p_org;
      if not found then
        raise exception 'Хувилбар олдсонгүй' using errcode = '22023', hint = 'catalog.bad_variant';
      end if;
    else
      v_vid := app.uuid_v7();
      insert into public.product_variants (id, organization_id, product_id, sku, name, attributes, is_default)
      values (v_vid, p_org, v_id, v_sku, nullif(btrim(coalesce(v_var ->> 'name', '')), ''),
              coalesce(v_var -> 'attributes', '{}'::jsonb), v_i = 1);
    end if;
    v_keep := v_keep || v_vid;

    -- Бар код: жагсаалтаар солино.
    delete from public.barcodes b
     where b.variant_id = v_vid
       and b.barcode <> all (array(select btrim(x) from jsonb_array_elements_text(coalesce(v_var -> 'barcodes', '[]')) x));
    for v_bc in select distinct btrim(x) from jsonb_array_elements_text(coalesce(v_var -> 'barcodes', '[]')) x
                 where btrim(x) <> '' loop
      if v_bc !~ '^[0-9A-Za-z\-]{4,32}$' then
        raise exception 'Бар код буруу' using errcode = '22023', hint = 'catalog.bad_barcode';
      end if;
      insert into public.barcodes (organization_id, variant_id, barcode) values (p_org, v_vid, v_bc)
      on conflict do nothing;
      if not exists (select 1 from public.barcodes b where b.organization_id = p_org and b.barcode = v_bc and b.variant_id = v_vid) then
        raise exception 'Бар код давхардсан' using errcode = '23505', hint = 'catalog.barcode_taken';
      end if;
    end loop;

    -- Үндсэн үнэ
    if v_var ? 'price' and nullif(v_var ->> 'price', '') is not null then
      v_price := (v_var ->> 'price')::numeric;
      if exists (select 1 from public.variant_prices vp where vp.variant_id = v_vid and vp.branch_id is null
                    and upper_inf(vp.valid) and vp.price = v_price) then
        null;                                                   -- өөрчлөгдөөгүй
      elsif not v_can_price then
        raise exception 'Үнэ өөрчлөх эрхгүй' using errcode = '42501', hint = 'catalog.price_forbidden';
      else
        perform app.set_price(p_org, v_vid, null, v_price, v_uid);
      end if;
    end if;
  end loop;

  -- Жагсаалтад ороогүй хувилбарыг архивлаж бар кодыг нь чөлөөлнө.
  delete from public.barcodes b using public.product_variants v
   where b.variant_id = v.id and v.product_id = v_id and v.id <> all (v_keep);
  update public.product_variants set archived_at = now(), is_default = false
   where product_id = v_id and id <> all (v_keep) and archived_at is null;

  -- Савлагааны нэгж (1 хайрцаг = 24 ш)
  if p ? 'units' then
    delete from public.product_units pu
     where pu.product_id = v_id
       and pu.unit_id <> all (array(select nullif(x ->> 'unit_id', '')::uuid from jsonb_array_elements(p -> 'units') x));
    insert into public.product_units (organization_id, product_id, unit_id, factor)
    select p_org, v_id, (x ->> 'unit_id')::uuid, (x ->> 'factor')::numeric
      from jsonb_array_elements(p -> 'units') x
     where (x ->> 'unit_id')::uuid <> v_unit
    on conflict (product_id, unit_id) do update set factor = excluded.factor;
  end if;

  return v_id;
exception
  when unique_violation then
    get stacked diagnostics v_cname = constraint_name;
    if v_cname like '%sku%' then
      raise exception 'SKU давхардсан' using errcode = '23505', hint = 'catalog.sku_taken';
    end if;
    raise exception 'Бар код давхардсан' using errcode = '23505', hint = 'catalog.barcode_taken';
  when invalid_text_representation or check_violation then
    raise exception 'Утга буруу' using errcode = '22023', hint = 'catalog.bad_value';
  when foreign_key_violation then
    raise exception 'Холбоос буруу' using errcode = '22023', hint = 'catalog.bad_value';
end $$;
revoke all on function public.upsert_product(uuid, jsonb) from public, anon;
grant execute on function public.upsert_product(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 19.8 Одоогийн (нээлттэй) үнэ — барааны хуудсанд. Invoker: variant_prices-ийн RLS үйлчилнэ.
-- branch_id null = байгууллагын үндсэн үнэ, бусад нь салбарын тусгай үнэ.
-- ---------------------------------------------------------------------
create view public.open_prices with (security_invoker = true) as
select vp.organization_id, v.product_id, vp.variant_id, vp.branch_id, vp.price
  from public.variant_prices vp
  join public.product_variants v on v.id = vp.variant_id
 where upper_inf(vp.valid) and lower(vp.valid) <= clock_timestamp();
revoke all on public.open_prices from public, anon, authenticated;
grant select on public.open_prices to authenticated;
