-- =====================================================================
-- 17. Ажилтны (худалдагч, салбарын менежер) нэр + PIN нэвтрэлт
-- Имэйлгүй ажилтныг байгууллагын админ үүсгэнэ. PIN-ийг зөвхөн сервер (service_role) шалгана:
-- verify_staff_pin нь anon/authenticated-д хаалттай, Next.js Server Action нууц түлхүүрээр дуудна.
-- Brute force: гишүүнчлэл бүрт 5 буруу → 15 мин түгжээ (давтагдах тусам 2 дахин, 24 цаг хүртэл),
-- нэг IP-ээс нэг байгууллагад 15 минутад 20 буруу → тэр IP түр хаагдана.
-- Өргөтгөх migration: багана, хүснэгт нэмнэ, хуучин баганыг устгахгүй.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Нэвтрэх нэр: байгууллага дотор давтагдахгүй, жижиг үсэг (латин эсвэл кирилл), тоо, . _ -
-- ---------------------------------------------------------------------
alter table public.memberships
  add column username text check (username ~ '^[a-z0-9а-яёөү._-]{2,32}$');
create unique index memberships_org_username_uq on public.memberships (organization_id, username)
  where username is not null;

-- Имэйл, утасгүй ажилтан ч гишүүн байж болно (нэвтрэх нэртэй бол).
alter table public.memberships drop constraint memberships_check;
alter table public.memberships add constraint memberships_identity_check
  check (user_id is not null or invited_email is not null or invited_phone is not null or username is not null);

-- 20261214001000-д memberships-ийн SELECT-ийг баганаар өгсөн тул шинэ баганыг тусад нь нээнэ.
grant select (username) on public.memberships to authenticated;

-- ---------------------------------------------------------------------
-- IP-ээр хязгаарлах тоолуур (зөвхөн verify_staff_pin бичнэ, API-аар хандахгүй).
-- IP өөрөө хадгалагдахгүй: сервер HMAC-SHA256 хийж илгээнэ.
-- organization_id нь анхдагч түлхүүрт орсон тул тусдаа id, (organization_id, id) хэрэггүй.
-- ---------------------------------------------------------------------
create table public.pin_login_throttle (
  organization_id  uuid not null references public.organizations(id),
  ip_hash          text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  window_start     timestamptz not null default now(),
  failures         integer not null default 0,
  primary key (organization_id, ip_hash)
);
alter table public.pin_login_throttle enable row level security;   -- бодлогогүй = бүгд хаалттай
revoke all on public.pin_login_throttle from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Ажилтны данс байгууллага үүсгэхгүй (нүүр хуудас бүртгэл рүү чиглүүлдэг тул давхар хамгаалалт).
-- Ажилтны auth.users мөрийг сервер app_metadata.staff = true-тэй үүсгэнэ.
-- ---------------------------------------------------------------------
create or replace function app.is_staff_account() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'staff')::boolean, false);
$$;

create or replace function app.block_staff_org_create() returns trigger
language plpgsql set search_path = '' as $$
begin
  if app.is_staff_account() then
    raise exception 'Ажилтны данс байгууллага үүсгэхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  return new;
end $$;
create trigger organizations_no_staff before insert on public.organizations
  for each row execute function app.block_staff_org_create();

-- ---------------------------------------------------------------------
-- PIN: 4–6 оронтой тоо, 0000/1111, 1234/4321 маягийн дараалал хориотой.
-- ---------------------------------------------------------------------
create or replace function app.pin_is_weak(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p is null
      or p !~ '^[0-9]{4,6}$'
      or p ~ '^(.)\1+$'
      or position(p in '01234567890') > 0
      or position(p in '09876543210') > 0;
$$;

create or replace function app.hash_pin(p text) returns text
language sql volatile set search_path = '' as $$
  select extensions.crypt(p, extensions.gen_salt('bf', 8));
$$;

-- ---------------------------------------------------------------------
-- Админ ажилтан үүсгэх. p = {display_name, username, pin, role: cashier|branch_manager, branch_id?}
-- user_id null үлдэнэ: анх PIN-ээр нэвтрэхэд сервер auth хэрэглэгч үүсгэж холбоно.
-- ---------------------------------------------------------------------
create or replace function public.create_staff_member(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := (select auth.uid());
  v_name     text := trim(p ->> 'display_name');
  v_username text := lower(trim(p ->> 'username'));
  v_pin      text := p ->> 'pin';
  v_role     text := coalesce(nullif(p ->> 'role', ''), 'cashier');
  v_branch   uuid := nullif(p ->> 'branch_id', '')::uuid;
  v_role_id  uuid;
  v_mem      uuid;
begin
  if v_uid is null then
    raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required';
  end if;
  if not app.has_permission(p_org, 'members.manage') then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  if not exists (select 1 from public.organizations where id = p_org and status = 'active') then
    raise exception 'Байгууллага идэвхгүй' using errcode = 'P0001', hint = 'org.not_editable';
  end if;
  if v_name is null or length(v_name) not between 2 and 60 then
    raise exception 'Нэр буруу' using errcode = 'P0001', hint = 'staff.bad_name';
  end if;
  if v_username is null or v_username !~ '^[a-z0-9а-яёөү._-]{2,32}$' then
    raise exception 'Нэвтрэх нэр буруу' using errcode = 'P0001', hint = 'staff.bad_username';
  end if;
  if app.pin_is_weak(v_pin) then
    raise exception 'PIN сул' using errcode = 'P0001', hint = 'staff.weak_pin';
  end if;
  if v_role not in ('cashier', 'branch_manager') then
    raise exception 'Үүрэг буруу' using errcode = 'P0001', hint = 'staff.bad_role';
  end if;
  select id into v_role_id from public.roles
   where organization_id = p_org and code = v_role and archived_at is null;
  if v_role_id is null then
    raise exception 'Үүрэг олдсонгүй' using errcode = 'P0001', hint = 'staff.bad_role';
  end if;
  if v_branch is not null and not exists (
       select 1 from public.branches where id = v_branch and organization_id = p_org and archived_at is null) then
    raise exception 'Салбар буруу' using errcode = 'P0001', hint = 'staff.bad_branch';
  end if;

  begin
    insert into public.memberships (organization_id, status, display_name, username, pin_hash)
    values (p_org, 'active', v_name, v_username, app.hash_pin(v_pin))
    returning id into v_mem;
  exception when unique_violation then
    raise exception 'Нэвтрэх нэр давхардсан' using errcode = 'P0001', hint = 'staff.username_taken';
  end;

  insert into public.role_assignments (organization_id, membership_id, role_id, branch_id, granted_by)
  values (p_org, v_mem, v_role_id, v_branch, v_uid);

  return jsonb_build_object('id', v_mem, 'username', v_username);
end $$;
revoke all on function public.create_staff_member(uuid, jsonb) from public, anon;
grant execute on function public.create_staff_member(uuid, jsonb) to authenticated;

-- Ажилтны мөрийг эрх шалгаж түгжинэ (PIN солих, идэвхгүй болгоход).
create or replace function app.lock_staff_for_admin(p_membership uuid) returns public.memberships
language plpgsql security definer set search_path = '' as $$
declare v_mem public.memberships;
begin
  if (select auth.uid()) is null then
    raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required';
  end if;
  select * into v_mem from public.memberships where id = p_membership and username is not null for update;
  if v_mem.id is null or not app.has_permission(v_mem.organization_id, 'members.manage') then
    -- Байгууллага, ажилтан байгаа эсэхийг задруулахгүй.
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  return v_mem;
end $$;
revoke all on function app.lock_staff_for_admin(uuid) from public, anon, authenticated;

create or replace function public.reset_staff_pin(p_membership uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.lock_staff_for_admin(p_membership);
  if app.pin_is_weak(p_pin) then
    raise exception 'PIN сул' using errcode = 'P0001', hint = 'staff.weak_pin';
  end if;
  update public.memberships
     set pin_hash = app.hash_pin(p_pin), pin_failed_count = 0, pin_locked_until = null
   where id = p_membership;
end $$;
revoke all on function public.reset_staff_pin(uuid, text) from public, anon;
grant execute on function public.reset_staff_pin(uuid, text) to authenticated;

-- Идэвхгүй болгосон ажилтан нэвтэрч чадахгүй, нэвтэрсэн сешн нь өгөгдөлд хандахгүй (org_ids()).
create or replace function public.set_staff_active(p_membership uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.lock_staff_for_admin(p_membership);
  update public.memberships
     set status = case when p_active then 'active' else 'disabled' end::public.member_status,
         disabled_at = case when p_active then null else now() end,
         pin_failed_count = 0, pin_locked_until = null
   where id = p_membership;
end $$;
revoke all on function public.set_staff_active(uuid, boolean) from public, anon;
grant execute on function public.set_staff_active(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- PIN шалгах — ЗӨВХӨН service_role (Next.js сервер). Алдааг exception биш үр дүнгээр буцаана:
-- exception гарвал транзакц буцаж, буруу оролдлогын тоо хадгалагдахгүй.
-- Буцаах: {ok:true, membership_id, user_id, organization_id, display_name}
--      эсвэл {ok:false, reason: invalid|locked|rate_limited}
-- ---------------------------------------------------------------------
create or replace function public.verify_staff_pin(p_org_slug text, p_username text, p_pin text, p_ip_hash text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_window  constant interval := interval '15 minutes';
  c_ip_max  constant int := 20;
  v_org     uuid;
  v_thr     public.pin_login_throttle;
  v_mem     public.memberships;
  v_fails   int;
  v_lock    timestamptz;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select id into v_org from public.organizations where slug = lower(trim(p_org_slug)) and status = 'active';
  if v_org is null then
    perform extensions.crypt('0000', '$2a$08$abcdefghijklmnopqrstuu');   -- хугацааг ойролцоо байлгах
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  -- IP-ийн хязгаар
  insert into public.pin_login_throttle (organization_id, ip_hash) values (v_org, p_ip_hash)
  on conflict (organization_id, ip_hash) do nothing;
  select * into v_thr from public.pin_login_throttle
   where organization_id = v_org and ip_hash = p_ip_hash for update;
  if v_thr.window_start < now() - c_window then
    update public.pin_login_throttle set window_start = now(), failures = 0
     where organization_id = v_org and ip_hash = p_ip_hash;
    v_thr.failures := 0;
  end if;
  if v_thr.failures >= c_ip_max then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  select * into v_mem from public.memberships
   where organization_id = v_org and username = lower(trim(p_username))
     and status = 'active' and pin_hash is not null
   for update;

  if v_mem.id is not null and v_mem.pin_locked_until > now() then
    update public.pin_login_throttle set failures = failures + 1
     where organization_id = v_org and ip_hash = p_ip_hash;
    return jsonb_build_object('ok', false, 'reason', 'locked', 'until', v_mem.pin_locked_until);
  end if;

  if v_mem.id is not null and p_pin ~ '^[0-9]{4,6}$'
     and extensions.crypt(p_pin, v_mem.pin_hash) = v_mem.pin_hash then
    -- Тоолуур тэг бол бичихгүй (аудитын мөр, бичилт багасгана).
    update public.memberships set pin_failed_count = 0, pin_locked_until = null
     where id = v_mem.id and (pin_failed_count <> 0 or pin_locked_until is not null);
    return jsonb_build_object('ok', true, 'membership_id', v_mem.id, 'user_id', v_mem.user_id,
                              'organization_id', v_org, 'display_name', v_mem.display_name);
  end if;

  -- Буруу: IP-ийн тоолуур, хуучин мөр цэвэрлэх (цөөн мөр, индексгүй ч жижиг хүснэгт)
  update public.pin_login_throttle set failures = failures + 1
   where organization_id = v_org and ip_hash = p_ip_hash;
  delete from public.pin_login_throttle
   where ctid in (select ctid from public.pin_login_throttle where window_start < now() - interval '1 day' limit 50);

  if v_mem.id is null then
    perform extensions.crypt('0000', '$2a$08$abcdefghijklmnopqrstuu');
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  v_fails := v_mem.pin_failed_count + 1;
  if v_fails % 5 = 0 then
    -- 5 → 15 мин, 10 → 30 мин, 15 → 60 мин … 24 цаг хүртэл
    v_lock := now() + least(interval '15 minutes' * power(2, v_fails / 5 - 1), interval '24 hours');
  end if;
  update public.memberships set pin_failed_count = least(v_fails, 1000), pin_locked_until = v_lock
   where id = v_mem.id;
  if v_lock is not null then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'until', v_lock);
  end if;
  return jsonb_build_object('ok', false, 'reason', 'invalid');
end $$;
revoke all on function public.verify_staff_pin(text, text, text, text) from public, anon, authenticated;
grant execute on function public.verify_staff_pin(text, text, text, text) to service_role;

-- Анх нэвтрэхэд сервер үүсгэсэн auth хэрэглэгчийг ажилтантай холбоно (нэг л удаа).
create or replace function public.attach_staff_user(p_membership uuid, p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  update public.memberships set user_id = p_user
   where id = p_membership and user_id is null and username is not null
  returning display_name into v_name;
  if not found then
    return false;
  end if;
  update public.profiles set full_name = v_name where id = p_user;
  return true;
end $$;
revoke all on function public.attach_staff_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.attach_staff_user(uuid, uuid) to service_role;
