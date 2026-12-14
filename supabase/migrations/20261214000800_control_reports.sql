-- 10. Хяналт: аудит, батламж, мэдэгдэл
-- ---------------------------------------------------------------------
create table public.audit_log (
  id                 bigint generated always as identity primary key,
  organization_id    uuid,
  branch_id          uuid,
  actor_user_id      uuid,
  support_session_id uuid,
  action             text not null,                           -- 'INSERT'|'UPDATE'|'DELETE' эсвэл 'sale.void','price.update'
  entity_type        text not null,
  entity_id          text,
  before             jsonb,
  after              jsonb,
  ip                 inet,
  user_agent         text,
  created_at         timestamptz not null default now()
);
create index on public.audit_log (organization_id, created_at desc);
create index on public.audit_log (entity_type, entity_id);

create table public.approvals (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  branch_id        uuid,
  kind             text not null check (kind in ('discount','refund','void','price_change','stock_adjustment','transfer')),
  status           public.approval_status not null default 'pending',
  requested_by     uuid not null references auth.users(id),
  decided_by       uuid references auth.users(id),
  payload          jsonb not null,
  reason           text,
  created_at       timestamptz not null default now(),
  decided_at       timestamptz,
  expires_at       timestamptz not null default now() + interval '15 minutes',
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  check (decided_by is null or decided_by <> requested_by)          -- өөрийгөө батлахгүй
);
create index on public.approvals (organization_id, status) where status = 'pending';

create table public.notifications (
  id               uuid primary key default app.uuid_v7(),
  organization_id  uuid not null references public.organizations(id),
  user_id          uuid not null references auth.users(id),
  kind             text not null,
  title            text not null,
  body             text,
  link             text,
  read_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc) where read_at is null;

-- ---------------------------------------------------------------------
-- 11. Тайлангийн нэгтгэл, зорилт, баяр
-- ---------------------------------------------------------------------
create table public.daily_branch_sales (
  organization_id  uuid not null,
  branch_id        uuid not null,
  business_date    date not null,
  gross            numeric(16,2) not null default 0,
  discounts        numeric(16,2) not null default 0,
  returns          numeric(16,2) not null default 0,
  net              numeric(16,2) not null default 0,
  cogs             numeric(18,4) not null default 0,
  receipts         int not null default 0,
  return_receipts  int not null default 0,
  items_qty        numeric(16,3) not null default 0,
  by_payment       jsonb not null default '{}',               -- {"cash":…, "card":…, "qpay":…}
  updated_at       timestamptz not null default now(),
  primary key (branch_id, business_date),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create index on public.daily_branch_sales (organization_id, business_date);

create table public.daily_variant_sales (
  organization_id  uuid not null,
  branch_id        uuid not null,
  business_date    date not null,
  variant_id       uuid not null,
  qty              numeric(16,3) not null default 0,
  net              numeric(16,2) not null default 0,
  cogs             numeric(18,4) not null default 0,
  primary key (branch_id, business_date, variant_id),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);
create index on public.daily_variant_sales (organization_id, business_date);

create table public.hourly_branch_sales (
  organization_id  uuid not null,
  branch_id        uuid not null,
  business_date    date not null,
  hour             smallint not null check (hour between 0 and 23),
  net              numeric(16,2) not null default 0,
  receipts         int not null default 0,
  primary key (branch_id, business_date, hour),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);

create table public.branch_targets (
  organization_id  uuid not null,
  branch_id        uuid not null,
  period           daterange not null,
  amount           numeric(16,2) not null check (amount > 0),
  primary key (branch_id, period),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  exclude using gist (branch_id with =, period with &&)
);

create table public.holidays (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid references public.organizations(id),  -- null = улсын
  holiday_date     date not null,
  name             text not null,                             -- «Цагаан сар (шинийн нэгэн)»
  kind             text not null default 'public',
  unique nulls not distinct (organization_id, holiday_date, name)
);


