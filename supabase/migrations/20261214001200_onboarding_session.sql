-- =====================================================================
-- 16. Нэвтрэлт, байгууллага бүртгэх (4 алхам), сешний контекст
-- 03-database-schema.md §5: create_organization (1.2), get_session_context (1.1).
-- Алдаа бүр `hint`-д тогтвортой түлхүүртэй (UI i18n-ээр харуулна).
-- =====================================================================

-- Шинэ хэрэглэгч бүрт profiles мөр.
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- organizations: settings.manage эрхтэй хэрэглэгч slug, status, onboarding_step, plan_id-г
-- шууд UPDATE-ээр өөрчилж болохооргүй (жишээ нь «suspended»-ээс өөрөө «active» болгох).
-- Хүснэгтийн UPDATE эрхийг хурааж, аюулгүй баганад л буцааж өгнө. Төлөвийн шилжилт зөвхөн RPC-ээр.
revoke update on public.organizations from authenticated;
grant update (legal_name, display_name, industry, description, founded_year, registry_no, legal_form,
              is_vat_payer, is_city_tax_payer, branding, contacts, address, settings)
  on public.organizations to authenticated;

-- ---------------------------------------------------------------------
-- URL нэр сул эсэх (бүртгэлийн 1-р алхамд бичих зуур)
-- ---------------------------------------------------------------------
create or replace function public.check_slug_available(p_slug text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'
     and p_slug not in ('admin','api','app','pos','login','logout','invite','onboarding','settings',
                        'help','support','static','assets','www','mail','status','docs','auth')
     and not exists (select 1 from public.organizations where slug = p_slug);
$$;
revoke all on function public.check_slug_available(text) from public, anon;
grant execute on function public.check_slug_available(text) to authenticated;

-- ---------------------------------------------------------------------
-- 1-р алхам: байгууллага үүсгэх
-- p = {display_name, slug, industry, description?, founded_year?}
-- Байгууллага + идэвхтэй гишүүнчлэл + системийн 4 үүргийн хуулбар + эзэмшигчид admin, executive
-- + үндсэн нэгжүүд. Нэг транзакц.
-- ---------------------------------------------------------------------
create or replace function public.create_organization(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := (select auth.uid());
  v_org  uuid;
  v_mem  uuid;
  v_slug text := lower(trim(p ->> 'slug'));
  v_name text := trim(p ->> 'display_name');
begin
  if v_uid is null then
    raise exception 'Нэвтрээгүй' using errcode = '42501', hint = 'auth.required';
  end if;
  -- Спамаас: нэг хэрэглэгч дуусаагүй 3-аас олон бүртгэл эхлүүлэхгүй.
  if (select count(*) from public.organizations
       where created_by = v_uid and status = 'onboarding') >= 3 then
    raise exception 'Дуусаагүй бүртгэл хэт олон' using errcode = 'P0001', hint = 'org.too_many_pending';
  end if;
  if not public.check_slug_available(v_slug) then
    raise exception 'URL нэр боломжгүй' using errcode = '23505', hint = 'org.slug_taken';
  end if;

  insert into public.organizations (slug, legal_name, display_name, industry, description, founded_year,
                                    status, onboarding_step, created_by)
  values (v_slug, v_name, v_name, coalesce(p ->> 'industry', 'retail'), nullif(trim(p ->> 'description'), ''),
          (p ->> 'founded_year')::smallint, 'onboarding', 2, v_uid)
  returning id into v_org;

  insert into public.memberships (organization_id, user_id, status, display_name)
  values (v_org, v_uid, 'active',
          (select full_name from public.profiles where id = v_uid))
  returning id into v_mem;

  -- Системийн загвар үүргүүдийг хуулна (байгууллага өөрийнхөө хувилбарыг засна).
  with src as (
    select id, code, name from public.roles where organization_id is null and is_system and archived_at is null
  ), ins as (
    insert into public.roles (organization_id, code, name, is_system)
    select v_org, code, name, true from src
    returning id, code
  )
  insert into public.role_permissions (role_id, permission_code, limits)
  select ins.id, rp.permission_code, rp.limits
    from ins join src on src.code = ins.code
    join public.role_permissions rp on rp.role_id = src.id;

  -- Эзэмшигч: байгууллагын бүх хүрээнд admin + executive.
  insert into public.role_assignments (organization_id, membership_id, role_id, granted_by)
  select v_org, v_mem, r.id, v_uid
    from public.roles r where r.organization_id = v_org and r.code in ('admin', 'executive');

  insert into public.units (organization_id, code, name, allows_fraction) values
    (v_org, 'ш', 'ширхэг', false), (v_org, 'кг', 'килограмм', true), (v_org, 'л', 'литр', true),
    (v_org, 'м', 'метр', true), (v_org, 'хайрцаг', 'хайрцаг', false), (v_org, 'багц', 'багц', false);

  return jsonb_build_object('id', v_org, 'slug', v_slug, 'onboarding_step', 2);
end $$;
revoke all on function public.create_organization(jsonb) from public, anon;
grant execute on function public.create_organization(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 1–4-р алхам хадгалах (буцаж засахад ч). Хадгалаад onboarding_step-ийг урагшлуулна.
-- p_step 1: {display_name, industry, description, founded_year}   (slug өөрчлөгдөхгүй)
-- p_step 2: {skip} эсвэл {legal_name, registry_no, is_vat_payer, is_city_tax_payer}
-- p_step 3: {contacts:{…}, address:{…}}
-- p_step 4: {branding:{primary, secondary?, logo_light?, logo_dark?, receipt_footer?, palette}}
--           → status 'active', onboarding_step 5
-- jsonb-ийн бүтцийг Server Action zod-оор шалгана (03 §6); энд зөвхөн аюулгүй байдлын шалгалт.
-- ---------------------------------------------------------------------
create or replace function public.save_onboarding_step(p_org uuid, p_step int, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org public.organizations;
begin
  if not app.has_permission(p_org, 'settings.manage') then
    raise exception 'Эрхгүй' using errcode = '42501', hint = 'auth.forbidden';
  end if;
  select * into v_org from public.organizations where id = p_org for update;
  if v_org.status not in ('onboarding', 'active') then
    raise exception 'Байгууллага идэвхгүй' using errcode = 'P0001', hint = 'org.not_editable';
  end if;
  if p_step not between 1 and 4 or p_step > v_org.onboarding_step then
    raise exception 'Алхам буруу' using errcode = '22023', hint = 'onboarding.bad_step';
  end if;

  case p_step
  when 1 then
    update public.organizations set
      display_name = trim(p ->> 'display_name'),
      legal_name   = case when legal_name = display_name then trim(p ->> 'display_name') else legal_name end,
      industry     = coalesce(p ->> 'industry', industry),
      description  = nullif(trim(p ->> 'description'), ''),
      founded_year = (p ->> 'founded_year')::smallint
    where id = p_org;
  when 2 then
    if not coalesce((p ->> 'skip')::boolean, false) then
      update public.organizations set
        legal_name        = trim(p ->> 'legal_name'),
        registry_no       = nullif(p ->> 'registry_no', ''),
        is_vat_payer      = coalesce((p ->> 'is_vat_payer')::boolean, false),
        is_city_tax_payer = coalesce((p ->> 'is_city_tax_payer')::boolean, false)
      where id = p_org;
    end if;
  when 3 then
    update public.organizations set
      contacts = coalesce(p -> 'contacts', '{}'),
      address  = coalesce(p -> 'address', '{}')
    where id = p_org;
  when 4 then
    -- Брэндийн өнгө <style>-д орно: hex-ээс өөр утга орохгүй.
    if coalesce(p #>> '{branding,primary}', '') !~ '^#[0-9A-Fa-f]{6}$' then
      raise exception 'Өнгө буруу' using errcode = '22023', hint = 'brand.bad_color';
    end if;
    if exists (select 1 from jsonb_each_text(coalesce(p #> '{branding,palette,light}', '{}')
                              || coalesce(p #> '{branding,palette,dark}', '{}')) e
                where e.value !~ '^#[0-9a-f]{6}$') then
      raise exception 'Палитр буруу' using errcode = '22023', hint = 'brand.bad_palette';
    end if;
    if coalesce(p #>> '{branding,logo_light}', '') <> '' and p #>> '{branding,logo_light}' not like p_org::text || '/%'
       or coalesce(p #>> '{branding,logo_dark}', '') <> '' and p #>> '{branding,logo_dark}' not like p_org::text || '/%' then
      raise exception 'Логоны зам буруу' using errcode = '22023', hint = 'brand.bad_logo_path';
    end if;
    update public.organizations set branding = p -> 'branding' where id = p_org;
  end case;

  update public.organizations set
    onboarding_step = greatest(onboarding_step, p_step + 1),
    status = case when p_step = 4 and status = 'onboarding' then 'active'::public.org_status else status end
  where id = p_org
  returning onboarding_step, status into v_org.onboarding_step, v_org.status;

  return jsonb_build_object('onboarding_step', v_org.onboarding_step, 'status', v_org.status);
end $$;
revoke all on function public.save_onboarding_step(uuid, int, jsonb) from public, anon;
grant execute on function public.save_onboarding_step(uuid, int, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- [org]/layout.tsx-д: нэг дуудлагаар байгууллага, брэнд, гишүүнчлэл, эрх, салбарууд.
-- Гишүүн биш бол null (байгууллага байгаа эсэхийг ч задруулахгүй).
-- ---------------------------------------------------------------------
create or replace function public.get_session_context(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_org public.organizations;
  v_mem public.memberships;
begin
  select o.* into v_org from public.organizations o
   where o.slug = p_slug and o.id = any (app.org_ids());
  if v_org.id is null then
    return null;
  end if;
  select m.* into v_mem from public.memberships m
   where m.organization_id = v_org.id and m.user_id = v_uid and m.status = 'active';

  return jsonb_build_object(
    'organization', jsonb_build_object(
      'id', v_org.id, 'slug', v_org.slug, 'display_name', v_org.display_name, 'status', v_org.status,
      'onboarding_step', v_org.onboarding_step, 'industry', v_org.industry, 'branding', v_org.branding),
    'membership', case when v_mem.id is null then null
                       else jsonb_build_object('id', v_mem.id, 'display_name', v_mem.display_name) end,
    'is_support', v_mem.id is null,
    -- Байгууллагын хүрээтэй эрх (бүх салбарт хүчинтэй)
    'permissions', coalesce((
      select jsonb_agg(distinct rp.permission_code order by rp.permission_code)
        from public.role_assignments ra
        join public.role_permissions rp on rp.role_id = ra.role_id
       where ra.membership_id = v_mem.id and ra.branch_id is null and ra.region_id is null
         and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now())), '[]'),
    -- Зөвхөн зарим салбар/бүсэд хүчинтэй эрх (цэс харуулахад)
    'branch_permissions', coalesce((
      select jsonb_agg(distinct rp.permission_code order by rp.permission_code)
        from public.role_assignments ra
        join public.role_permissions rp on rp.role_id = ra.role_id
       where ra.membership_id = v_mem.id and (ra.branch_id is not null or ra.region_id is not null)
         and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now())), '[]'),
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name) order by b.code)
        from public.branches b
       where b.organization_id = v_org.id and b.id = any (app.branch_ids()) and b.archived_at is null), '[]')
  );
end $$;
revoke all on function public.get_session_context(text) from public, anon;
grant execute on function public.get_session_context(text) to authenticated;
