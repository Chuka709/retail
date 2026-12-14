-- 5. Каталог
-- ---------------------------------------------------------------------
create table public.units (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id),
  code             text not null,                            -- ш, кг, л, хайрцаг
  name             text not null,
  allows_fraction  boolean not null default false,           -- кг: true, ш: false
  unique (organization_id, id),
  unique (organization_id, code)
);

create table public.categories (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id),
  parent_id        uuid,
  name             text not null,
  sort_order       int not null default 0,
  created_at       timestamptz not null default now(),
  archived_at      timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, parent_id) references public.categories (organization_id, id),
  check (parent_id is distinct from id)
);
create index on public.categories (organization_id, parent_id);

create table public.brands (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id),
  name             text not null,
  archived_at      timestamptz,
  unique (organization_id, id),
  unique (organization_id, name)
);

create table public.products (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations(id),
  category_id          uuid,
  brand_id             uuid,
  name                 text not null check (length(name) between 1 and 200),
  kind                 public.product_kind not null default 'goods',
  base_unit_id         uuid not null,
  vat_type             public.vat_type not null default 'standard',
  city_tax_applies     boolean not null default false,
  classification_code  text,                                 -- И-баримтын барааны ангиллын код (БҮНА)
  description          text,
  image_path           text,
  track_stock          boolean not null default true,        -- үйлчилгээ: false
  search_text          text not null default '',             -- trigger-ээр
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  created_by           uuid references auth.users(id),
  archived_at          timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, category_id)  references public.categories (organization_id, id),
  foreign key (organization_id, brand_id)     references public.brands (organization_id, id),
  foreign key (organization_id, base_unit_id) references public.units (organization_id, id)
);
create index on public.products (organization_id, category_id) where archived_at is null;
create index products_search_trgm on public.products using gin (search_text extensions.gin_trgm_ops);
create trigger products_updated before update on public.products for each row execute function app.set_updated_at();

-- Худалдаалах нэгж: бараа бүр дор хаяж нэг хувилбартай (өнгө, размергүй бол нэг «үндсэн» хувилбар).
create table public.product_variants (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  product_id       uuid not null,
  sku              text not null,
  name             text,                                      -- «Улаан / M»; null бол барааны нэр
  attributes       jsonb not null default '{}',               -- {"өнгө":"улаан","размер":"M"}
  is_default       boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  archived_at      timestamptz,
  unique (organization_id, id),
  unique (organization_id, sku),
  foreign key (organization_id, product_id) references public.products (organization_id, id)
);
create unique index product_variants_one_default on public.product_variants (product_id) where is_default;
create index on public.product_variants (product_id);
create trigger product_variants_updated before update on public.product_variants for each row execute function app.set_updated_at();

-- Хэмжих нэгжийн хөрвүүлэлт: 1 хайрцаг = 24 ширхэг
create table public.product_units (
  organization_id  uuid not null,
  product_id       uuid not null,
  unit_id          uuid not null,
  factor           numeric(14,4) not null check (factor > 0),  -- үндсэн нэгжээр
  primary key (product_id, unit_id),
  foreign key (organization_id, product_id) references public.products (organization_id, id),
  foreign key (organization_id, unit_id)    references public.units (organization_id, id)
);

-- Нэг хувилбар олон бар кодтой байж болно (ширхэг, хайрцгийн бар код)
create table public.barcodes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  variant_id       uuid not null,
  barcode          text not null check (barcode ~ '^[0-9A-Za-z\-]{4,32}$'),
  unit_id          uuid,                                      -- null = үндсэн нэгж
  created_at       timestamptz not null default now(),
  unique (organization_id, barcode),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, unit_id)    references public.units (organization_id, id)
);
create index on public.barcodes (variant_id);

-- Багц: багц зарагдахад бүрэлдэхүүн бүрийн үлдэгдэл хасагдана
create table public.bundle_components (
  organization_id       uuid not null,
  bundle_variant_id     uuid not null,
  component_variant_id  uuid not null,
  qty                   numeric(14,3) not null check (qty > 0),
  primary key (bundle_variant_id, component_variant_id),
  foreign key (organization_id, bundle_variant_id)    references public.product_variants (organization_id, id),
  foreign key (organization_id, component_variant_id) references public.product_variants (organization_id, id),
  check (bundle_variant_id <> component_variant_id)
);

-- Үнэ: нэг л эх сурвалж. branch_id null = байгууллагын үндсэн үнэ; салбарын мөр түүнийг дарна.
-- Хүчинтэй хугацаа давхцахгүй (exclusion constraint) тул үнийн түүх энэ хүснэгт өөрөө.
create table public.variant_prices (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  variant_id       uuid not null,
  branch_id        uuid,
  price            numeric(14,2) not null check (price >= 0),
  valid            tstzrange not null default tstzrange(now(), null, '[)'),
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  exclude using gist (
    variant_id with =,
    (coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    valid with &&
  )
);
create index on public.variant_prices (variant_id, branch_id) where upper_inf(valid);

-- Салбар тус бүрийн тохиргоо: худалдаалах эсэх, доод үлдэгдэл
create table public.branch_variant_settings (
  organization_id  uuid not null,
  branch_id        uuid not null,
  variant_id       uuid not null,
  is_sellable      boolean not null default true,
  min_qty          numeric(14,3),
  reorder_qty      numeric(14,3),
  primary key (branch_id, variant_id),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

-- Одоогийн үнэ (салбарынх байвал түүнийг, үгүй бол байгууллагынх)
create view public.current_prices with (security_invoker = true) as
select distinct on (b.id, v.id)
  v.organization_id, b.id as branch_id, v.id as variant_id, p.price, p.branch_id is not null as is_branch_override
from public.product_variants v
join public.branches b on b.organization_id = v.organization_id
join public.variant_prices p on p.variant_id = v.id and upper_inf(p.valid) and lower(p.valid) <= now()
                             and (p.branch_id = b.id or p.branch_id is null)
order by b.id, v.id, (p.branch_id is null);

-- ---------------------------------------------------------------------
