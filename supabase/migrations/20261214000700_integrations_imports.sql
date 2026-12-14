-- 9. Интеграци, импорт
-- ---------------------------------------------------------------------
create table public.integration_sources (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations(id),
  branch_id        uuid,
  kind             text not null check (kind in ('file','api_push','webhook','pull_connector')),
  name             text not null,
  connector        text,                                      -- pull холбогчийн нэр
  config           jsonb not null default '{}',               -- нууц утга энд биш, Supabase Vault-д
  field_ownership  jsonb not null default '{}',               -- {"products.name":"central","sales":"source"}
  last_synced_at   timestamptz,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);

create table public.api_keys (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  source_id        uuid not null,
  name             text not null,
  key_prefix       text not null unique,                      -- харуулах, хайх зориулалттай эхний 8 тэмдэгт
  key_hash         text not null,                             -- sha256(түлхүүр)
  scopes           text[] not null check (cardinality(scopes) > 0),
  branch_ids       uuid[],                                    -- null = бүх салбар
  expires_at       timestamptz,
  last_used_at     timestamptz,
  revoked_at       timestamptz,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  foreign key (organization_id, source_id) references public.integration_sources (organization_id, id)
);

create table public.import_batches (
  id               uuid primary key default app.uuid_v7(),
  organization_id  uuid not null,
  source_id        uuid,
  entity           public.import_entity not null,
  file_path        text,                                      -- Storage: imports/{org_id}/{batch_id}.xlsx
  file_sha256      text,
  mapping          jsonb not null default '{}',               -- баганын тааруулга (дахин ашиглана)
  status           public.import_status not null default 'uploaded',
  total_rows       int not null default 0,
  new_rows         int not null default 0,
  updated_rows     int not null default 0,
  error_rows       int not null default 0,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  committed_at     timestamptz,
  rolled_back_at   timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, source_id) references public.integration_sources (organization_id, id)
);
create unique index import_same_file_once on public.import_batches (organization_id, file_sha256)
  where status in ('committing','committed');
alter table public.sales add foreign key (organization_id, import_batch_id) references public.import_batches (organization_id, id);
alter table public.sales add foreign key (organization_id, integration_source_id) references public.integration_sources (organization_id, id);
alter table public.sales add check (external_id is null or integration_source_id is not null or import_batch_id is not null);

create table public.import_rows (
  id               bigint generated always as identity primary key,
  organization_id  uuid not null,
  batch_id         uuid not null,
  row_no           int not null,
  raw              jsonb not null,                            -- өөрчлөгдөхгүй
  normalized       jsonb,
  status           public.import_row_status,
  errors           jsonb,                                     -- [{"field":"price","code":"not_number","message":"Үнэ тоо биш байна"}]
  target_id        uuid,
  unique (batch_id, row_no),
  foreign key (organization_id, batch_id) references public.import_batches (organization_id, id) on delete cascade
);
create index on public.import_rows (batch_id, status);

create table public.external_refs (
  organization_id  uuid not null,
  source_id        uuid not null,
  entity_type      text not null,                             -- 'variant','branch','sale'
  external_id      text not null,
  internal_id      uuid not null,
  content_hash     text,                                      -- агуулга өөрчлөгдсөн эсэх
  updated_at       timestamptz not null default now(),
  primary key (source_id, entity_type, external_id),
  foreign key (organization_id, source_id) references public.integration_sources (organization_id, id)
);
create index on public.external_refs (entity_type, internal_id);

create table public.sync_conflicts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  source_id        uuid,
  entity_type      text not null,
  internal_id      uuid not null,
  field            text not null,
  current_value    jsonb,
  incoming_value   jsonb,
  status           text not null default 'open' check (status in ('open','kept_current','took_incoming')),
  resolved_by      uuid references auth.users(id),
  resolved_at      timestamptz,
  created_at       timestamptz not null default now(),
  foreign key (organization_id, source_id) references public.integration_sources (organization_id, id)
);
create index on public.sync_conflicts (organization_id) where status = 'open';

-- API push-ийн Idempotency-Key (24 цаг хадгална)
create table public.idempotency_keys (
  organization_id  uuid not null references public.organizations(id),
  key              text not null,
  request_hash     text not null,
  response         jsonb,
  created_at       timestamptz not null default now(),
  primary key (organization_id, key)
);

-- ---------------------------------------------------------------------
