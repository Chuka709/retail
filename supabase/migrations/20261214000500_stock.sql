-- 6. Үлдэгдэл: өөрчлөгдөхгүй хөдөлгөөн + тооцоолсон үлдэгдэл
-- ---------------------------------------------------------------------
-- Партишнд бэлэн: PK нь business_date-тэй, энэ хүснэгт рүү FK заахгүй.
create table public.stock_movements (
  id               bigint generated always as identity,
  organization_id  uuid not null,
  branch_id        uuid not null,
  variant_id       uuid not null,
  movement_type    public.movement_type not null,
  qty              numeric(14,3) not null check (qty <> 0),    -- үндсэн нэгжээр, тэмдэгтэй (+ орлого, − зарлага)
  unit_cost        numeric(18,4),
  business_date    date not null,
  occurred_at      timestamptz not null default now(),
  source_type      text not null,                             -- 'sale','import_batch','stocktake','transfer','manual'
  source_id        uuid not null,
  source_line      int not null default 0,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  primary key (business_date, id),
  unique (source_type, source_id, source_line, variant_id, movement_type, business_date),  -- дахин боловсруулахад давхардахгүй
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);
create index on public.stock_movements (branch_id, variant_id, business_date);
create index on public.stock_movements using brin (occurred_at);

create table public.stock_balances (
  organization_id  uuid not null,
  branch_id        uuid not null,
  variant_id       uuid not null,
  qty              numeric(14,3) not null default 0,
  avg_cost         numeric(18,4) not null default 0,          -- жигнэсэн дундаж өртөг (ADR-005)
  is_negative_flag boolean generated always as (qty < 0) stored,
  updated_at       timestamptz not null default now(),
  primary key (branch_id, variant_id),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);
create index on public.stock_balances (organization_id, branch_id) where qty < 0;

create table public.stocktakes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  branch_id        uuid not null,
  status           public.stocktake_status not null default 'draft',
  scope            jsonb not null default '{}',               -- {"category_ids":[…]} эсвэл бүтэн
  started_at       timestamptz,
  posted_at        timestamptz,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);

create table public.stocktake_lines (
  organization_id  uuid not null,
  stocktake_id     uuid not null,
  variant_id       uuid not null,
  system_qty       numeric(14,3),                             -- тоолж эхлэх үеийн агшин зураг
  counted_qty      numeric(14,3),
  counted_by       uuid references auth.users(id),
  counted_at       timestamptz,
  primary key (stocktake_id, variant_id),
  foreign key (organization_id, stocktake_id) references public.stocktakes (organization_id, id),
  foreign key (organization_id, variant_id)   references public.product_variants (organization_id, id)
);

-- ---------------------------------------------------------------------
