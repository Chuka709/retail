-- =====================================================================
-- Нэгдсэн удирдлагын систем — өгөгдлийн сангийн схем (v2, backend хяналтын дараах)
-- Зорилтот орчин: Supabase Postgres 17. Локал шалгалт: Postgres 16 + Supabase stub.
-- Дүрэм:
--   * Тенантын хүснэгт бүр organization_id-тэй, (organization_id, id) давтагдашгүй;
--     хүүхэд хүснэгтүүд нийлмэл FK-ээр эцгийнхээ байгууллагад заавал харьяалагдана.
--   * Устгахгүй: archived_at. Санхүүгийн мөрийг хэзээ ч устгахгүй, засахгүй
--     (буцаалт, хүчингүй болголтоор засна).
--   * Мөнгө numeric(14,2), өртөг numeric(18,4), тоо хэмжээ numeric(14,3). float хэрэглэхгүй.
--   * Цагийг timestamptz (UTC), тайланг business_date (Asia/Ulaanbaatar)-аар.
--   * security definer функц бүр search_path = '' бөгөөд нэрийг бүтэн бичнэ.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pg_trgm   with schema extensions;
create extension if not exists unaccent  with schema extensions;
create extension if not exists btree_gist with schema extensions;
grant usage on schema extensions to authenticated, service_role;   -- Supabase дээр аль хэдийн өгөгдсөн
-- pgmq: дараалал (И-баримт, нэгтгэл, импорт). Supabase-д багтсан; энгийн Postgres дээр (stub-тай шалгалт) алгасна.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pgmq') then
    create extension if not exists pgmq;
    perform pgmq.create(q) from unnest(array['ebarimt','aggregates','imports','qpay_check','notifications']) q;
  end if;
end $$;
-- pg_cron-ийг шөнийн ажил нэмэх үед (1.7) асаана.

create schema if not exists app;      -- дотоод туслах функц (API-д ил гарахгүй)
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 0. Туслах функцүүд
-- ---------------------------------------------------------------------

-- UUIDv7: цагаар эрэмбэлэгдсэн тул том хүснэгтийн индекс жигд өснө.
-- Postgres 18 руу шилжихэд native uuidv7()-оор солино.
create or replace function app.uuid_v7() returns uuid
language sql volatile set search_path = '' as $$
  select encode(
    set_bit(set_bit(
      overlay(uuid_send(gen_random_uuid())
              placing substring(int8send(floor(extract(epoch from clock_timestamp()) * 1000)::bigint) from 3)
              from 1 for 6),
      52, 1), 53, 1), 'hex')::uuid;
$$;

create or replace function app.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Хайлтын хэвийн хэлбэр: кирилл → латин галиг, жижиг үсэг, өргөлтгүй.
-- «Цамц» → «tsamts», «Өндөг» → «ondog», «Хүнс»/«khuns»/«huns» → «huns».
create or replace function app.search_norm(p text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
           translate(lower(coalesce(p, '')),
                     'абвгдзийклмнопрстуүөфхэыьъ',
                     'abvgdziiklmnoprstuuofhei'),
           'kh', 'h'), 'ц', 'ts'), 'ч', 'ch'), 'ш', 'sh'), 'щ', 'sh'),
           'ж', 'j'), 'е', 'e'), 'ё', 'yo'), 'ю', 'yu'), 'я', 'ya'), 'ye', 'e');
$$;

-- ---------------------------------------------------------------------
-- 1. Төрлүүд (enum)
-- ---------------------------------------------------------------------
create type public.org_status       as enum ('onboarding','active','suspended','archived');
create type public.branch_kind      as enum ('store','warehouse','service_point');
create type public.branch_status    as enum ('active','temporarily_closed','archived');
create type public.member_status    as enum ('invited','active','disabled');
create type public.theme_pref       as enum ('light','dark','system');
create type public.product_kind     as enum ('goods','service','bundle');
create type public.vat_type         as enum ('standard','zero','exempt');
create type public.movement_type    as enum ('sale','sale_return','receipt','transfer_out','transfer_in','adjustment','stocktake','opening','void');
create type public.sale_kind        as enum ('sale','return');
create type public.sale_status      as enum ('completed','voided');
create type public.record_source    as enum ('pos','manual','import','api');
create type public.payment_method   as enum ('cash','card','qpay','socialpay','bank_transfer','other');
create type public.shift_status     as enum ('open','closed');
create type public.ebarimt_status   as enum ('pending','sent','failed','voided','not_required');
create type public.payment_status   as enum ('created','paid','failed','expired','cancelled');
create type public.import_entity    as enum ('products','prices','stock','sales');
create type public.import_status    as enum ('uploaded','parsing','validated','committing','committed','failed','rolled_back');
create type public.import_row_status as enum ('new','update','unchanged','error','skipped');
create type public.approval_status  as enum ('pending','approved','rejected','expired');
create type public.stocktake_status as enum ('draft','counting','review','posted','cancelled');

-- ---------------------------------------------------------------------
