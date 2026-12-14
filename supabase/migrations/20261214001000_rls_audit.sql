-- =====================================================================
-- 12. RLS туслах функцүүд
-- =====================================================================
create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()));
$$;

-- Хэрэглэгчийн хандах байгууллагууд: идэвхтэй гишүүнчлэл + нээлттэй дэмжлэгийн сешн
create or replace function app.org_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x.organization_id), '{}')
  from (
    select m.organization_id from public.memberships m
     join public.organizations o on o.id = m.organization_id and o.status <> 'archived'
     where m.user_id = (select auth.uid()) and m.status = 'active'
    union all
    select s.organization_id from public.support_sessions s
     where s.admin_user_id = (select auth.uid()) and s.ended_at is null
       and now() >= s.started_at and now() < s.expires_at
  ) x;
$$;

-- Хэрэглэгчийн хамрах хүрээн дэх салбарууд (байгууллага | бүс | салбар, хугацаа харгалзсан)
create or replace function app.branch_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x.id), '{}')
  from (
    select b.id
      from public.memberships m
      join public.role_assignments ra on ra.membership_id = m.id
           and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now())
      join public.branches b on b.organization_id = m.organization_id
           and (ra.branch_id = b.id
                or (ra.branch_id is null and ra.region_id = b.region_id)
                or (ra.branch_id is null and ra.region_id is null))
     where m.user_id = (select auth.uid()) and m.status = 'active'
    union all
    select b.id from public.branches b
     where b.organization_id in (
       select s.organization_id from public.support_sessions s
        where s.admin_user_id = (select auth.uid()) and s.ended_at is null
          and now() >= s.started_at and now() < s.expires_at)
  ) x;
$$;

-- Зөвшөөрөл. p_branch null бол байгууллагын түвшний (зөвхөн байгууллагын хүрээтэй үүрэг) эрх шаардана.
create or replace function app.has_permission(p_org uuid, p_perm text, p_branch uuid default null)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.memberships m
      join public.role_assignments ra on ra.membership_id = m.id
           and ra.valid_from <= now() and (ra.valid_until is null or ra.valid_until > now())
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_code = p_perm
      left join public.branches b on b.id = p_branch and b.organization_id = p_org
     where m.user_id = (select auth.uid()) and m.status = 'active' and m.organization_id = p_org
       and (
         (ra.branch_id is null and ra.region_id is null)
         or (p_branch is not null and ra.branch_id = p_branch)
         or (p_branch is not null and ra.branch_id is null and ra.region_id = b.region_id)
       )
  );
$$;

-- =====================================================================
-- 13. Аудит: trigger-ээр, зөвхөн нэмэгдэнэ
-- =====================================================================
create or replace function app.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_before jsonb; v_after jsonb;
  v_row jsonb := coalesce(v_new, v_old);
  v_headers jsonb := nullif(current_setting('request.headers', true), '')::jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(o.key, o.value), jsonb_object_agg(o.key, v_new -> o.key)
      into v_before, v_after
      from jsonb_each(v_old) o
     where o.value is distinct from v_new -> o.key and o.key not in ('updated_at','search_text');
    if v_before is null then return new; end if;     -- өөрчлөлтгүй
  else
    v_before := v_old; v_after := v_new;
  end if;

  insert into public.audit_log (organization_id, branch_id, actor_user_id, support_session_id,
                                action, entity_type, entity_id, before, after, ip, user_agent)
  values (
    case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
         else (v_row ->> 'organization_id')::uuid end,
    (v_row ->> 'branch_id')::uuid,
    (select auth.uid()),
    nullif(current_setting('app.support_session_id', true), '')::uuid,
    tg_op, tg_table_name, v_row ->> 'id', v_before, v_after,
    nullif(split_part(v_headers ->> 'x-forwarded-for', ',', 1), '')::inet,
    v_headers ->> 'user-agent');
  return coalesce(new, old);
end $$;

create or replace function app.audit_log_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log нь зөвхөн нэмэгддэг хүснэгт' using errcode = '42501';
end $$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function app.audit_log_immutable();

-- Аудит шаардлагатай хүснэгтүүд
do $$
declare t text;
begin
  foreach t in array array['organizations','memberships','role_assignments','role_permissions','roles',
                           'branches','devices','products','product_variants','barcodes','variant_prices',
                           'branch_variant_settings','api_keys','integration_sources','approvals',
                           'support_sessions','stocktakes'] loop
    execute format('create trigger %I after insert or update or delete on public.%I
                    for each row execute function app.audit_row()', t || '_audit', t);
  end loop;
end $$;

-- Барааны хайлтын текст
create or replace function app.products_search_text() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.search_text := app.search_norm(extensions.unaccent('extensions.unaccent'::regdictionary, new.name));
  return new;
end $$;
create trigger products_search before insert or update of name on public.products
  for each row execute function app.products_search_text();

-- =====================================================================
-- 14. RLS бодлогууд
-- =====================================================================
-- Дүрэм:
--   A) Унших: байгууллагын хүснэгт → organization_id = any(org_ids());
--             салбарын хүснэгт → нэмээд branch_id = any(branch_ids()).
--   B) Нэг хүснэгтийн CRUD (бараа, салбар, ангилал…) → insert/update бодлого + has_permission + аудит trigger.
--   C) Олон хүснэгтэд хүрдэг гүйлгээ (борлуулалт, импорт батлах, үлдэгдэл, тооллого) → бичих бодлогогүй;
--      зөвхөн security definer RPC.
--   D) Устгах бодлого байхгүй (archived_at).

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- A) Байгууллагын түвшний унших бодлого
do $$
declare t text;
begin
  foreach t in array array['memberships','roles','role_assignments','regions','units','categories','brands',
                           'products','product_variants','product_units','barcodes','bundle_components',
                           'variant_prices','integration_sources','import_batches','import_rows',
                           'external_refs','sync_conflicts','approvals','holidays'] loop
    execute format($f$create policy %I on public.%I for select to authenticated
                      using (organization_id = any ((select app.org_ids())::uuid[]))$f$, t || '_read', t);
  end loop;
end $$;

-- A) Салбарын түвшний унших бодлого
do $$
declare t text;
begin
  foreach t in array array['branches','devices','branch_variant_settings','stock_movements','stock_balances',
                           'stocktakes','shifts','sales','sale_items','ebarimt_receipts',
                           'payment_transactions','daily_branch_sales','daily_variant_sales',
                           'hourly_branch_sales','branch_targets'] loop
    execute format($f$create policy %I on public.%I for select to authenticated
                      using (organization_id = any ((select app.org_ids())::uuid[])
                             and %s = any ((select app.branch_ids())::uuid[]))$f$,
                   t || '_read', t, case when t = 'branches' then 'id' else 'branch_id' end);
  end loop;
end $$;

create policy stocktake_lines_read on public.stocktake_lines for select to authenticated
  using (stocktake_id in (select id from public.stocktakes));     -- stocktakes-ийн RLS дамжина
create policy sale_payments_read on public.sale_payments for select to authenticated
  using (sale_id in (select id from public.sales where organization_id = any ((select app.org_ids())::uuid[])));

create policy organizations_read on public.organizations for select to authenticated
  using (id = any ((select app.org_ids())::uuid[]) or (select app.is_platform_admin()));
create policy holidays_public_read on public.holidays for select to authenticated using (organization_id is null);
create policy plans_read on public.plans for select to authenticated using (true);
create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated
  using (role_id in (select id from public.roles));
create policy roles_system_read on public.roles for select to authenticated using (organization_id is null);
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid())
         or id in (select m.user_id from public.memberships m where m.organization_id = any ((select app.org_ids())::uuid[])));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy notifications_own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_mark_read on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy audit_read on public.audit_log for select to authenticated
  using (organization_id = any ((select app.org_ids())::uuid[]) and app.has_permission(organization_id, 'audit.view'));
create policy support_sessions_read on public.support_sessions for select to authenticated
  using (organization_id = any ((select app.org_ids())::uuid[]));  -- байгууллагын хэрэглэгч «дэмжлэг нэвтэрсэн»-ийг харна

-- B) Нэг хүснэгтийн CRUD-ын бичих бодлого
do $$
declare r record;
begin
  for r in select * from (values
      ('regions','branches.manage'), ('units','catalog.manage'), ('categories','catalog.manage'),
      ('brands','catalog.manage'), ('products','catalog.manage'), ('product_variants','catalog.manage'),
      ('product_units','catalog.manage'), ('barcodes','catalog.manage'), ('bundle_components','catalog.manage'),
      ('variant_prices','price.update'), ('integration_sources','integrations.manage'),
      ('holidays','settings.manage')) as v(t, perm)
  loop
    execute format($f$create policy %I on public.%I for insert to authenticated
                      with check (app.has_permission(organization_id, %L))$f$, r.t || '_insert', r.t, r.perm);
    execute format($f$create policy %I on public.%I for update to authenticated
                      using (organization_id = any ((select app.org_ids())::uuid[]))
                      with check (app.has_permission(organization_id, %L))$f$, r.t || '_update', r.t, r.perm);
  end loop;
end $$;

create policy branches_insert on public.branches for insert to authenticated
  with check (app.has_permission(organization_id, 'branches.manage'));
create policy branches_update on public.branches for update to authenticated
  using (organization_id = any ((select app.org_ids())::uuid[]))
  with check (app.has_permission(organization_id, 'branches.manage', id));
create policy devices_write on public.devices for insert to authenticated
  with check (app.has_permission(organization_id, 'devices.manage', branch_id));
create policy bvs_write on public.branch_variant_settings for insert to authenticated
  with check (app.has_permission(organization_id, 'stock.settings', branch_id));
create policy bvs_update on public.branch_variant_settings for update to authenticated
  using (branch_id = any ((select app.branch_ids())::uuid[]))
  with check (app.has_permission(organization_id, 'stock.settings', branch_id));
create policy organizations_update on public.organizations for update to authenticated
  using (id = any ((select app.org_ids())::uuid[]))
  with check (app.has_permission(id, 'settings.manage'));

-- Багана нуух: Supabase authenticated-д хүснэгтийн түвшний SELECT өгдөг тул баганын REVOKE ажиллахгүй.
-- Иймд хүснэгтийн SELECT-ийг хурааж, нууц баганаас бусдад нь л баганын эрх өгнө.
-- Өртөг, ашиг зөвхөн тайлангийн RPC-ээр (reports.finance.view эрх шалгана). PIN, түлхүүрийн hash хэзээ ч гарахгүй.
do $$
declare r record; v_cols text;
begin
  for r in select * from (values
      ('sale_items',          array['unit_cost']),
      ('stock_movements',     array['unit_cost']),
      ('stock_balances',      array['avg_cost']),
      ('daily_branch_sales',  array['cogs']),
      ('daily_variant_sales', array['cogs']),
      ('memberships',         array['pin_hash','pin_failed_count','pin_locked_until']),
      ('api_keys',            array['key_hash'])) as v(t, hidden)
  loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
      from information_schema.columns
     where table_schema = 'public' and table_name = r.t and column_name <> all (r.hidden);
    execute format('revoke select on public.%I from authenticated, anon', r.t);
    execute format('grant select (%s) on public.%I to authenticated', v_cols, r.t);
  end loop;
end $$;

-- anon (нэвтрээгүй) ямар ч хүснэгтэд хандахгүй; брэнд лого нь Storage-ийн public bucket-аас.
revoke all on all tables in schema public from anon;
-- audit_log: зөвхөн унших
revoke insert, update, delete, truncate on public.audit_log from authenticated;
-- Санхүүгийн мөрийг API-аар шууд бичихгүй (зөвхөн RPC). RLS бодлого байхгүй тул хэдийн хаалттай,
-- гэхдээ давхар хамгаалалт болгож эрхийг нь хураана.
revoke insert, update, delete on public.sales, public.sale_items, public.sale_payments, public.stock_movements,
  public.stock_balances, public.shifts, public.ebarimt_receipts, public.payment_transactions,
  public.daily_branch_sales, public.daily_variant_sales, public.hourly_branch_sales, public.import_rows,
  public.external_refs, public.idempotency_keys, public.platform_admins, public.support_sessions
  from authenticated;

