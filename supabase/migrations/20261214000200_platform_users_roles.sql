-- 2. Платформ
-- ---------------------------------------------------------------------
create table public.plans (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  limits      jsonb not null default '{}',          -- {"branches":10,"users":50}
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- Супер админ: хэрэглэгч өөрөө өөрчилж чадахгүй тусдаа хүснэгт.
create table public.platform_admins (
  user_id     uuid primary key references auth.users(id) on delete restrict,
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id)
);

create table public.organizations (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$')
                     check (slug not in ('admin','api','app','pos','login','logout','invite','onboarding','settings',
                                         'help','support','static','assets','www','mail','status','docs','auth')),  -- маршруттай давхцахгүй
  legal_name         text not null check (length(legal_name) between 2 and 200),
  display_name       text not null check (length(display_name) between 2 and 60),
  industry           text not null default 'retail',     -- хүнс, хувцас, гоо сайхан, эм, үйлчилгээ…
  description        text check (length(description) <= 500),
  founded_year       smallint check (founded_year between 1900 and 2100),
  registry_no        text check (registry_no ~ '^[0-9]{7}$|^[0-9]{11,12}$'),  -- РД (7 орон) эсвэл ТТД; 0-р шатанд баталгаажуулна
  legal_form         text,
  is_vat_payer       boolean not null default false,
  is_city_tax_payer  boolean not null default false,
  timezone           text not null default 'Asia/Ulaanbaatar',
  currency           char(3) not null default 'MNT',
  status             public.org_status not null default 'onboarding',
  onboarding_step    smallint not null default 1 check (onboarding_step between 1 and 5), -- 5 = дууссан
  plan_id            uuid references public.plans(id),
  branding           jsonb not null default '{}',   -- {primary:"#1D4ED8", secondary, logo_light, logo_dark, icon, receipt_footer}
  contacts           jsonb not null default '{}',   -- {email, phone, website, socials[], contact_person{}}
  address            jsonb not null default '{}',   -- {province, district, khoroo, line, lat, lng}
  settings           jsonb not null default '{}',   -- {discount_approval_pct, negative_stock:"block"|"allow_flag", city_tax_rate, ebarimt_enabled}
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  created_by         uuid references auth.users(id),
  archived_at        timestamptz
);
create trigger organizations_updated before update on public.organizations for each row execute function app.set_updated_at();

-- Супер админы дэмжлэгийн горим: шалтгаантай, хугацаатай, аудиттай.
create table public.support_sessions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id),
  admin_user_id    uuid not null references public.platform_admins(user_id),
  reason           text not null check (length(reason) >= 10),
  started_at       timestamptz not null default now(),
  expires_at       timestamptz not null,
  ended_at         timestamptz,
  check (expires_at > started_at and expires_at <= started_at + interval '8 hours')
);
create index on public.support_sessions (admin_user_id, expires_at) where ended_at is null;

-- ---------------------------------------------------------------------
-- 3. Хэрэглэгч, үүрэг, зөвшөөрөл
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text check (length(full_name) <= 120),
  phone       text check (phone ~ '^\+976[0-9]{8}$'),
  locale      text not null default 'mn' check (locale in ('mn','en')),
  theme       public.theme_pref not null default 'system',
  density     text not null default 'comfortable' check (density in ('compact','comfortable')),
  avatar_path text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles for each row execute function app.set_updated_at();

create table public.memberships (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations(id),
  user_id           uuid references auth.users(id),             -- урилга хүлээгдэж буй үед null
  status            public.member_status not null default 'invited',
  display_name      text,
  invited_email     text,
  invited_phone     text,
  pin_hash          text,                                       -- crypt(pin, gen_salt('bf'))
  pin_failed_count  smallint not null default 0,
  pin_locked_until  timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  disabled_at       timestamptz,
  unique (organization_id, id),
  unique (organization_id, user_id),
  check (user_id is not null or invited_email is not null or invited_phone is not null)
);
create index on public.memberships (user_id) where status = 'active';
create trigger memberships_updated before update on public.memberships for each row execute function app.set_updated_at();

-- Зөвшөөрлийн каталог (кодоор удирдана, байгууллага өөрчлөхгүй)
create table public.permissions (
  code         text primary key check (code ~ '^[a-z_]+(\.[a-z_]+)+$'),  -- sales.create, stock.transfer.approve
  module       text not null,
  description  text not null
);

create table public.roles (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid references public.organizations(id),    -- null = системийн загвар үүрэг
  code             text not null,
  name             text not null,
  is_system        boolean not null default false,
  created_at       timestamptz not null default now(),
  archived_at      timestamptz,
  unique nulls not distinct (organization_id, code)
);
create unique index roles_org_id_uq on public.roles (organization_id, id);

create table public.role_permissions (
  role_id          uuid not null references public.roles(id) on delete cascade,
  permission_code  text not null references public.permissions(code),
  limits           jsonb,                                       -- {"max_discount_pct":10,"max_refund":50000}
  primary key (role_id, permission_code)
);

-- Хэн + ямар үүрэг + хаана (байгууллага | бүс | салбар) + хэзээ хүртэл
create table public.role_assignments (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  membership_id    uuid not null,
  role_id          uuid not null references public.roles(id),
  region_id        uuid,
  branch_id        uuid,
  valid_from       timestamptz not null default now(),
  valid_until      timestamptz,                                -- түр эрх
  granted_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  foreign key (organization_id, membership_id) references public.memberships (organization_id, id),
  check (region_id is null or branch_id is null),
  check (valid_until is null or valid_until > valid_from)
);

create table public.invitations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id),
  membership_id    uuid not null,
  token_hash       text not null unique,                       -- токены sha256; токен өөрөө хадгалагдахгүй
  expires_at       timestamptz not null,
  accepted_at      timestamptz,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  foreign key (organization_id, membership_id) references public.memberships (organization_id, id)
);

-- ---------------------------------------------------------------------
