-- 7. Борлуулалт
-- ---------------------------------------------------------------------
create table public.shifts (
  id                    uuid primary key default app.uuid_v7(),
  organization_id       uuid not null,
  branch_id             uuid not null,
  device_id             uuid not null,
  opened_by             uuid not null,                         -- membership
  closed_by             uuid,
  status                public.shift_status not null default 'open',
  business_date         date not null,                         -- нээгдсэн өдөр; шөнө дундаас давсан ч энэ өдөрт
  opened_at             timestamptz not null default now(),
  closed_at             timestamptz,
  opening_cash          numeric(14,2) not null default 0,
  expected_cash         numeric(14,2),
  counted_cash          numeric(14,2),
  cash_difference       numeric(14,2) generated always as (counted_cash - expected_cash) stored,
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, device_id) references public.devices (organization_id, id),
  foreign key (organization_id, opened_by) references public.memberships (organization_id, id),
  foreign key (organization_id, closed_by) references public.memberships (organization_id, id)
);
create unique index shifts_one_open_per_device on public.shifts (device_id) where status = 'open';

create table public.sales (
  id                uuid primary key,                          -- клиент үүсгэнэ (UUIDv7) → офлайн давхардлаас хамгаална
  organization_id   uuid not null,
  branch_id         uuid not null,
  device_id         uuid,
  shift_id          uuid,
  cashier_id        uuid,                                      -- membership
  kind              public.sale_kind not null default 'sale',
  original_sale_id  uuid,                                      -- буцаалтын эх баримт
  receipt_no        text,                                      -- S03-K1-000123
  status            public.sale_status not null default 'completed',
  source            public.record_source not null,
  sold_at           timestamptz not null,
  business_date     date not null,
  subtotal          numeric(14,2) not null,                    -- хөнгөлөлтөөс өмнө
  discount_total    numeric(14,2) not null default 0,
  vat_total         numeric(14,2) not null default 0,
  city_tax_total    numeric(14,2) not null default 0,
  total             numeric(14,2) not null,                    -- төлөх дүн (НӨАТ, НХАТ орсон)
  ebarimt_status    public.ebarimt_status not null default 'not_required',
  customer_tin      text,                                      -- B2B баримт
  import_batch_id   uuid,
  integration_source_id uuid,                                  -- гадны POS (1А)
  external_id       text,                                      -- гадны POS-ын баримтын ID
  note              text,
  voided_at         timestamptz,
  voided_by         uuid references auth.users(id),
  void_reason       text,
  created_by        uuid references auth.users(id),
  created_at        timestamptz not null default now(),
  unique (organization_id, id),
  unique (device_id, receipt_no),
  foreign key (organization_id, branch_id)        references public.branches (organization_id, id),
  foreign key (organization_id, device_id)        references public.devices (organization_id, id),
  foreign key (organization_id, shift_id)         references public.shifts (organization_id, id),
  foreign key (organization_id, cashier_id)       references public.memberships (organization_id, id),
  foreign key (organization_id, original_sale_id) references public.sales (organization_id, id),
  check (total = subtotal - discount_total),
  check (discount_total >= 0 and discount_total <= subtotal),
  check ((kind = 'return') = (original_sale_id is not null) or source <> 'pos'),
  check (status <> 'voided' or (voided_at is not null and void_reason is not null))
);
create index on public.sales (branch_id, business_date);
create index on public.sales (organization_id, business_date);
create index on public.sales (shift_id);
create index on public.sales (original_sale_id) where original_sale_id is not null;
-- Гадны POS-оос дахин ирсэн, дахин импортолсон баримт давхардахгүй
create unique index sales_external_once on public.sales (integration_source_id, external_id) where external_id is not null;
create index sales_ebarimt_pending on public.sales (organization_id) where ebarimt_status in ('pending','failed');

-- Мөр бүр зарагдсан үеийн үнэ, хөнгөлөлт, татвар, өртгийг агшин зургаар хадгална.
-- Партишнд бэлэн: PK-д business_date, энэ хүснэгт рүү FK заахгүй.
create table public.sale_items (
  id               bigint generated always as identity,
  organization_id  uuid not null,
  branch_id        uuid not null,
  sale_id          uuid not null,
  business_date    date not null,
  line_no          smallint not null,
  variant_id       uuid not null,
  unit_id          uuid,                                      -- зарсан нэгж (null = үндсэн)
  qty              numeric(14,3) not null check (qty > 0),    -- зарсан нэгжээр
  base_qty         numeric(14,3) not null check (base_qty > 0),
  unit_price       numeric(14,2) not null check (unit_price >= 0),
  discount_amount  numeric(14,2) not null default 0 check (discount_amount >= 0),
  line_total       numeric(14,2) not null,
  vat_amount       numeric(14,2) not null default 0,
  city_tax_amount  numeric(14,2) not null default 0,
  vat_type         public.vat_type not null,
  unit_cost        numeric(18,4),                             -- зарах үеийн дундаж өртөг
  primary key (business_date, id),
  unique (sale_id, line_no, business_date),
  foreign key (organization_id, sale_id)    references public.sales (organization_id, id),
  foreign key (organization_id, branch_id)  references public.branches (organization_id, id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  check (line_total = round(qty * unit_price, 2) - discount_amount)
);
create index on public.sale_items (sale_id);
create index on public.sale_items (branch_id, business_date, variant_id);

create table public.sale_payments (
  id               uuid primary key default app.uuid_v7(),
  organization_id  uuid not null,
  sale_id          uuid not null,
  method           public.payment_method not null,
  amount           numeric(14,2) not null check (amount <> 0),
  tendered         numeric(14,2),                             -- бэлэн: өгсөн мөнгө
  reference        text,                                      -- картын approval code, QPay invoice
  created_at       timestamptz not null default now(),
  foreign key (organization_id, sale_id) references public.sales (organization_id, id)
);
create index on public.sale_payments (sale_id);

-- ---------------------------------------------------------------------
-- 8. Татвар (И-баримт), төлбөр (QPay)
-- ---------------------------------------------------------------------
create table public.ebarimt_receipts (
  id               uuid primary key default app.uuid_v7(),
  organization_id  uuid not null,
  branch_id        uuid not null,
  sale_id          uuid not null,
  pos_no           text,
  receipt_type     text not null check (receipt_type in ('B2C','B2B')),
  bill_id          text,                                      -- ДДТД
  lottery          text,
  qr_data          text,
  status           public.ebarimt_status not null default 'pending',
  attempts         int not null default 0,
  last_error       text,
  request          jsonb,
  response         jsonb,
  sent_at          timestamptz,
  voided_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (organization_id, sale_id)   references public.sales (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create unique index ebarimt_one_active_per_sale on public.ebarimt_receipts (sale_id) where status <> 'voided';
create index on public.ebarimt_receipts (organization_id, status) where status in ('pending','failed');

create table public.payment_transactions (
  id               uuid primary key default app.uuid_v7(),
  organization_id  uuid not null,
  branch_id        uuid not null,
  sale_id          uuid,                                      -- төлбөр баталгаажих хүртэл null байж болно
  provider         text not null check (provider in ('qpay','socialpay','card_terminal')),
  provider_invoice_id text not null,
  amount           numeric(14,2) not null check (amount > 0),
  status           public.payment_status not null default 'created',
  last_checked_at  timestamptz,
  paid_at          timestamptz,
  raw              jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (provider, provider_invoice_id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, sale_id)   references public.sales (organization_id, id)
);
create index on public.payment_transactions (status, created_at) where status = 'created';

-- ---------------------------------------------------------------------
