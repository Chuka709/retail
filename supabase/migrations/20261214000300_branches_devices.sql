-- 4. Бүтэц: бүс, салбар, төхөөрөмж
-- ---------------------------------------------------------------------
create table public.regions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id),
  name             text not null,
  code             text,
  created_at       timestamptz not null default now(),
  archived_at      timestamptz,
  unique (organization_id, id),
  unique (organization_id, name)
);

create table public.branches (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations(id),
  region_id             uuid,
  code                  text not null check (code ~ '^[A-Z0-9]{1,6}$'),   -- баримтын угтварт орно: S03
  name                  text not null,
  kind                  public.branch_kind not null default 'store',
  province              text,                                  -- аймаг/хот
  district              text,                                  -- сум/дүүрэг
  khoroo                text,                                  -- баг/хороо
  address_line          text,
  lat                   numeric(9,6) check (lat between 41.5 and 52.2),   -- Монголын хүрээ
  lng                   numeric(9,6) check (lng between 87.7 and 119.95),
  ebarimt_district_code text,
  opening_hours         jsonb,                                 -- {"mon":[["09:00","21:00"]],…}
  phone                 text check (phone ~ '^\+976[0-9]{8}$'),
  manager_membership_id uuid,
  status                public.branch_status not null default 'active',
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  archived_at           timestamptz,
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, region_id) references public.regions (organization_id, id),
  foreign key (organization_id, manager_membership_id) references public.memberships (organization_id, id),
  check ((lat is null) = (lng is null))
);
create index on public.branches (organization_id, region_id);
create trigger branches_updated before update on public.branches for each row execute function app.set_updated_at();

-- role_assignments-ийн бүс/салбарын FK (branches үүссэний дараа)
alter table public.role_assignments
  add foreign key (organization_id, region_id) references public.regions (organization_id, id),
  add foreign key (organization_id, branch_id) references public.branches (organization_id, id);
create index on public.role_assignments (membership_id);

create table public.devices (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  branch_id        uuid not null,
  code             text not null check (code ~ '^[A-Z0-9]{1,4}$'),   -- K1 → баримт S03-K1-000123
  name             text not null,
  ebarimt_pos_no   text,
  receipt_seq      bigint not null default 0,                -- онлайн дугаарлалт; офлайн үед төхөөрөмж өөрөө
  last_seen_at     timestamptz,
  app_version      text,
  created_at       timestamptz not null default now(),
  archived_at      timestamptz,
  unique (organization_id, id),
  unique (branch_id, code),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);

-- ---------------------------------------------------------------------
