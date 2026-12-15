-- =====================================================================
-- 18. Салбар ба эрх (1.3-р давталт)
-- Бүс, салбар, касс — нэг хүснэгтийн CRUD (RLS бодлого + has_permission + аудит trigger).
-- Үүрэг, зөвшөөрөл, үүрэг оноолт (хамрах хүрээ + түр эрх) — зөвхөн security definer RPC.
-- Хамгаалалт: өөрт эрх нэмэхгүй, өөрт байхгүй эрхийг бусдад өгөхгүй, PIN-тэй дансанд удирдлагын эрх
-- өгөхгүй, сүүлчийн байнгын админыг хасахгүй.
-- Өргөтгөх migration: хуучин багана, функц устгахгүй.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 18.1 Баганын эрх: клиент зөвхөн аюулгүй баганыг бичнэ.
-- branches: organization_id, id өөрчлөгдөхгүй (салбарыг өөр байгууллага руу зөөхгүй).
-- devices: receipt_seq (баримтын дугаар), last_seen_at, app_version-ийг зөвхөн сервер бичнэ.
-- ---------------------------------------------------------------------
revoke update on public.branches from authenticated;
grant update (region_id, code, name, kind, province, district, khoroo, address_line, lat, lng,
              ebarimt_district_code, opening_hours, phone, manager_membership_id, status, archived_at)
  on public.branches to authenticated;

revoke update on public.regions from authenticated;
grant update (name, code, archived_at) on public.regions to authenticated;

revoke insert, update on public.devices from authenticated;
grant insert (id, organization_id, branch_id, code, name, ebarimt_pos_no) on public.devices to authenticated;
grant update (name, ebarimt_pos_no, archived_at) on public.devices to authenticated;

-- Төхөөрөмж засах бодлого (20261214001000-д зөвхөн insert байсан).
create policy devices_update on public.devices for update to authenticated
  using (branch_id = any ((select app.branch_ids())::uuid[]))
  with check (app.has_permission(organization_id, 'devices.manage', branch_id));

-- Нэг хэрэглэгч олон салбарт эрхтэй бол role_assignments-ийг гишүүнчлэлээр нь хайна (индекс 001000-д байгаа).
create index if not exists role_assignments_org_scope_idx on public.role_assignments (organization_id, branch_id, region_id);

-- ---------------------------------------------------------------------
-- 18.2 Бүсийн түвшний эрх: байгууллагын хүрээтэй эсвэл яг тэр бүсийн оноолт.
-- ---------------------------------------------------------------------
create or replace function app.has_region_permission(p_org uuid, p_perm text, p_region uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.memberships m
      join public.role_assignments ra on ra.membership_id = m.id
           and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now())
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_code = p_perm
     where m.user_id = (select auth.uid()) and m.status = 'active' and m.organization_id = p_org
       and ra.branch_id is null and (ra.region_id is null or ra.region_id = p_region)
  );
$$;
revoke all on function app.has_region_permission(uuid, text, uuid) from public, anon;

-- Тухайн хүрээнд (байгууллага | бүс | салбар) эрх байгаа эсэх.
create or replace function app.has_scope_permission(p_org uuid, p_perm text, p_region uuid, p_branch uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_branch is not null then app.has_permission(p_org, p_perm, p_branch)
    when p_region is not null then app.has_region_permission(p_org, p_perm, p_region)
    else app.has_permission(p_org, p_perm)
  end;
$$;
revoke all on function app.has_scope_permission(uuid, text, uuid, uuid) from public, anon;

-- Үүрэг оноох эрх: тухайн хүрээнд members.manage, НЭМЭЭД нэгийн нь:
--   а) байгууллагын түвшинд roles.manage (бүрэн админ: үүргийг өөрөө тодорхойлдог тул аль ч үүргийг олгоно,
--      жишээ нь админ өөрөө касс хийдэггүй ч худалдагчийн үүрэг өгнө);
--   б) үүргийн БҮХ зөвшөөрөл тухайн хүрээнд өөрт нь байх (HR, салбарын менежер эрхээ тойрч өсгөхгүй).
create or replace function app.can_grant_role(p_org uuid, p_role uuid, p_region uuid, p_branch uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_scope_permission(p_org, 'members.manage', p_region, p_branch)
     and (app.has_permission(p_org, 'roles.manage')
          or not exists (
            select 1 from public.role_permissions rp
             where rp.role_id = p_role
               and not app.has_scope_permission(p_org, rp.permission_code, p_region, p_branch)));
$$;
revoke all on function app.can_grant_role(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- Байгууллагад дор хаяж нэг идэвхтэй, байнгын (хугацаагүй), байгууллагын хүрээтэй, имэйл/Google
-- данстай гишүүн members.manage + roles.manage эрхтэй үлдэх ёстой. Үгүй бол хэн ч эрх засаж чадахгүй.
create or replace function app.assert_admin_remains(p_org uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1
      from public.memberships m
      join public.role_assignments ra on ra.membership_id = m.id
           and ra.branch_id is null and ra.region_id is null
           and ra.valid_from <= now() and ra.valid_until is null
     where m.organization_id = p_org and m.status = 'active' and m.user_id is not null and m.username is null
       and exists (select 1 from public.role_permissions rp
                    where rp.role_id = ra.role_id and rp.permission_code = 'members.manage')
       and exists (select 1 from public.role_permissions rp
                    where rp.role_id = ra.role_id and rp.permission_code = 'roles.manage')
  ) then
    raise exception 'Сүүлчийн админ' using errcode = 'P0001', hint = 'roles.last_admin';
  end if;
end $$;
revoke all on function app.assert_admin_remains(uuid) from public, anon, authenticated;

-- PIN-ээр нэвтэрдэг (сул баталгаажуулалттай) дансанд өгөхгүй зөвшөөрлүүд.
create or replace function app.is_admin_permission(p_code text) returns boolean
language sql immutable set search_path = '' as $$
  select p_code in ('members.manage', 'roles.manage', 'settings.manage', 'integrations.manage',
                    'branches.manage', 'audit.view');
$$;

-- ---------------------------------------------------------------------
-- 18.3 Үүрэг оноох. p = {membership_id, role_id, region_id?, branch_id?, valid_until?}
-- Хоёулаа хоосон = бүх байгууллага. valid_until = түр эрх (хугацаа дуусахад өөрөө хүчингүй болно).
-- ---------------------------------------------------------------------
create or replace function public.assign_role(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := (select auth.uid());
  v_mem    public.memberships;
  v_role   uuid := nullif(p ->> 'role_id', '')::uuid;
  v_region uuid := nullif(p ->> 'region_id', '')::uuid;
  v_branch uuid := nullif(p ->> 'branch_id', '')::uuid;
  v_until  timestamptz := nullif(p ->> 'valid_until', '')::timestamptz;
  v_id     uuid;
begin
  if v_uid is null then
    raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required';
  end if;
  if not app.has_scope_permission(p_org, 'members.manage', v_region, v_branch) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  select * into v_mem from public.memberships
   where id = nullif(p ->> 'membership_id', '')::uuid and organization_id = p_org;
  if v_mem.id is null or v_mem.status = 'disabled' then
    raise exception 'Гишүүн олдсонгүй' using errcode = 'P0001', hint = 'roles.bad_member';
  end if;
  if v_mem.user_id = v_uid then
    raise exception 'Өөртөө эрх өгөхгүй' using errcode = 'P0001', hint = 'roles.self_change';
  end if;
  if not exists (select 1 from public.roles
                  where id = v_role and organization_id = p_org and archived_at is null) then
    raise exception 'Үүрэг олдсонгүй' using errcode = 'P0001', hint = 'roles.bad_role';
  end if;
  if v_region is not null and v_branch is not null then
    raise exception 'Хүрээ буруу' using errcode = 'P0001', hint = 'roles.bad_scope';
  end if;
  if v_region is not null and not exists (
       select 1 from public.regions where id = v_region and organization_id = p_org and archived_at is null) then
    raise exception 'Бүс олдсонгүй' using errcode = 'P0001', hint = 'roles.bad_scope';
  end if;
  if v_branch is not null and not exists (
       select 1 from public.branches where id = v_branch and organization_id = p_org and archived_at is null) then
    raise exception 'Салбар олдсонгүй' using errcode = 'P0001', hint = 'roles.bad_scope';
  end if;
  if v_until is not null and v_until <= now() + interval '5 minutes' then
    raise exception 'Хугацаа буруу' using errcode = 'P0001', hint = 'roles.bad_until';
  end if;
  if v_mem.username is not null and exists (
       select 1 from public.role_permissions where role_id = v_role and app.is_admin_permission(permission_code)) then
    raise exception 'PIN-тэй дансанд удирдлагын эрх өгөхгүй' using errcode = 'P0001', hint = 'roles.staff_admin';
  end if;
  if not app.can_grant_role(p_org, v_role, v_region, v_branch) then
    raise exception 'Өөрт байхгүй эрх' using errcode = '42501', hint = 'roles.exceeds_own';
  end if;
  if exists (select 1 from public.role_assignments
              where membership_id = v_mem.id and role_id = v_role
                and region_id is not distinct from v_region and branch_id is not distinct from v_branch
                and (valid_until is null or valid_until > now())) then
    raise exception 'Давхардсан' using errcode = 'P0001', hint = 'roles.duplicate';
  end if;

  insert into public.role_assignments (organization_id, membership_id, role_id, region_id, branch_id,
                                       valid_until, granted_by)
  values (p_org, v_mem.id, v_role, v_region, v_branch, v_until, v_uid)
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;
revoke all on function public.assign_role(uuid, jsonb) from public, anon;
grant execute on function public.assign_role(uuid, jsonb) to authenticated;

-- Оноолтыг зогсоох. Эхэлсэн бол valid_until = одоо (түүх үлдэнэ), эхлээгүй бол устгана (аудитад үлдэнэ).
create or replace function public.end_role_assignment(p_assignment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ra  public.role_assignments;
  v_usr uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required';
  end if;
  select * into v_ra from public.role_assignments where id = p_assignment for update;
  if v_ra.id is null
     or not app.has_scope_permission(v_ra.organization_id, 'members.manage', v_ra.region_id, v_ra.branch_id) then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  select user_id into v_usr from public.memberships where id = v_ra.membership_id;
  if v_usr = (select auth.uid()) then
    raise exception 'Өөрийн эрхийг өөрөө өөрчлөхгүй' using errcode = 'P0001', hint = 'roles.self_change';
  end if;
  if v_ra.valid_until is not null and v_ra.valid_until <= now() then
    return;                                              -- аль хэдийн дууссан
  end if;
  if v_ra.valid_from < now() then
    update public.role_assignments set valid_until = now() where id = v_ra.id;
  else
    delete from public.role_assignments where id = v_ra.id;
  end if;
  perform app.assert_admin_remains(v_ra.organization_id);
end $$;
revoke all on function public.end_role_assignment(uuid) from public, anon;
grant execute on function public.end_role_assignment(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 18.4 Үүрэг үүсгэх, засах. p = {id?, name, permissions: [code…]}
-- Шинээр НЭМЖ буй зөвшөөрөл бүр засаж буй хүнд (байгууллагын хүрээнд) байх ёстой.
-- Үлдсэн зөвшөөрлийн хязгаар (limits) хэвээр; шинэ зөвшөөрөл хязгааргүй.
-- ---------------------------------------------------------------------
create or replace function public.save_role(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid := nullif(p ->> 'id', '')::uuid;
  v_name  text := trim(p ->> 'name');
  v_perms text[];
begin
  if (select auth.uid()) is null then
    raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required';
  end if;
  if not app.has_permission(p_org, 'roles.manage') then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  if v_name is null or length(v_name) not between 2 and 40 then
    raise exception 'Нэр буруу' using errcode = 'P0001', hint = 'roles.bad_name';
  end if;
  if jsonb_typeof(p -> 'permissions') <> 'array' then
    raise exception 'Зөвшөөрөл буруу' using errcode = 'P0001', hint = 'roles.bad_permission';
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_perms
    from jsonb_array_elements_text(p -> 'permissions') x;
  if cardinality(v_perms) = 0 then
    raise exception 'Хоосон үүрэг' using errcode = 'P0001', hint = 'roles.empty';
  end if;
  if exists (select 1 from unnest(v_perms) c where c not in (select code from public.permissions)) then
    raise exception 'Зөвшөөрөл буруу' using errcode = 'P0001', hint = 'roles.bad_permission';
  end if;

  if v_id is not null then
    perform 1 from public.roles where id = v_id and organization_id = p_org and archived_at is null for update;
    if not found then
      raise exception 'Үүрэг олдсонгүй' using errcode = 'P0001', hint = 'roles.bad_role';
    end if;
  end if;
  if exists (select 1 from public.roles
              where organization_id = p_org and archived_at is null and lower(name) = lower(v_name)
                and id is distinct from v_id) then
    raise exception 'Нэр давхардсан' using errcode = 'P0001', hint = 'roles.name_taken';
  end if;

  -- roles.manage эзэмшигч (байгууллагын түвшинд) аль ч зөвшөөрлийг үүрэгт оруулж болно; хэнд олгохыг
  -- assign_role (can_grant_role) хянана.

  if v_id is null then
    insert into public.roles (organization_id, code, name, is_system)
    values (p_org, 'custom_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), v_name, false)
    returning id into v_id;
  else
    update public.roles set name = v_name where id = v_id and name <> v_name;
    delete from public.role_permissions where role_id = v_id and permission_code <> all (v_perms);
  end if;
  insert into public.role_permissions (role_id, permission_code)
  select v_id, c from unnest(v_perms) c
  on conflict (role_id, permission_code) do nothing;

  perform app.assert_admin_remains(p_org);
  return jsonb_build_object('id', v_id);
end $$;
revoke all on function public.save_role(uuid, jsonb) from public, anon;
grant execute on function public.save_role(uuid, jsonb) to authenticated;

-- Өөрийн үүсгэсэн, хэнд ч оноогоогүй үүргийг архивлана. Системийн 4 үүргийг архивлахгүй.
create or replace function public.archive_role(p_role uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r public.roles;
begin
  select * into v_r from public.roles where id = p_role for update;
  if v_r.id is null or v_r.organization_id is null or not app.has_permission(v_r.organization_id, 'roles.manage') then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  if v_r.is_system then
    raise exception 'Системийн үүрэг' using errcode = 'P0001', hint = 'roles.system_locked';
  end if;
  if exists (select 1 from public.role_assignments
              where role_id = p_role and (valid_until is null or valid_until > now())) then
    raise exception 'Ашиглагдаж байна' using errcode = 'P0001', hint = 'roles.in_use';
  end if;
  update public.roles set archived_at = now() where id = p_role and archived_at is null;
end $$;
revoke all on function public.archive_role(uuid) from public, anon;
grant execute on function public.archive_role(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 18.5 Давхар хамгаалалт (бүх замд: create_staff_member, assign_role, save_role):
-- PIN-ээр нэвтэрдэг дансанд удирдлагын зөвшөөрөлтэй үүрэг хүчинтэй байж болохгүй.
-- ---------------------------------------------------------------------
create or replace function app.guard_staff_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.valid_until is null or new.valid_until > now())
     and exists (select 1 from public.memberships where id = new.membership_id and username is not null)
     and exists (select 1 from public.role_permissions
                  where role_id = new.role_id and app.is_admin_permission(permission_code)) then
    raise exception 'PIN-тэй дансанд удирдлагын эрх өгөхгүй' using errcode = 'P0001', hint = 'roles.staff_admin';
  end if;
  return new;
end $$;
create trigger role_assignments_staff_guard before insert or update of role_id, valid_until on public.role_assignments
  for each row execute function app.guard_staff_assignment();

create or replace function app.guard_staff_role_permission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if app.is_admin_permission(new.permission_code) and exists (
       select 1 from public.role_assignments ra
         join public.memberships m on m.id = ra.membership_id
        where ra.role_id = new.role_id and m.username is not null
          and (ra.valid_until is null or ra.valid_until > now())) then
    raise exception 'PIN-тэй ажилтанд оноосон үүрэгт удирдлагын эрх нэмэхгүй'
      using errcode = 'P0001', hint = 'roles.staff_admin';
  end if;
  return new;
end $$;
create trigger role_permissions_staff_guard before insert on public.role_permissions
  for each row execute function app.guard_staff_role_permission();
