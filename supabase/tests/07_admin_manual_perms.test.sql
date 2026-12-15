-- Админ үүрэг борлуулалт, үлдэгдлийг гараар оруулах эрхтэй; хасах боломжтой.
begin;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f0001', 'owner-f@example.mn');

select ok(exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                   where r.organization_id is null and r.code = 'admin' and rp.permission_code = 'sales.create'),
  '1. системийн Админ загварт sales.create бий');
select ok(exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                   where r.organization_id is null and r.code = 'admin' and rp.permission_code = 'stock.adjust'),
  '2. системийн Админ загварт stock.adjust бий');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Эрх Шалгах","slug":"perm-f"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug = 'perm-f';
create temp table ids as select (select id from public.organizations where slug = 'perm-f') as org;
grant select on ids to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0001","role":"authenticated"}', true);
select ok(app.has_permission((select org from ids), 'sales.create'), '3. шинэ байгууллагын эзэмшигч (Админ) борлуулалт бүртгэнэ');
select ok(app.has_permission((select org from ids), 'stock.adjust'), '4. шинэ байгууллагын эзэмшигч үлдэгдэл засна');

-- Үүргүүд хуудас role_permissions-оос уншдаг: RLS-ээр харагдана
select is((select count(*)::int from public.role_permissions rp join public.roles r on r.id = rp.role_id
            where r.organization_id = (select org from ids) and r.code = 'admin'
              and rp.permission_code in ('sales.create', 'stock.adjust')), 2,
  '5. Админ үүргийн зөвшөөрлүүдэд хоёулаа харагдана');

-- Хасаж болно
select lives_ok(format($$ select public.save_role(%L, jsonb_build_object(
    'id', (select id from public.roles where organization_id = %L and code = 'admin'),
    'name', 'Админ',
    'permissions', (select jsonb_agg(rp.permission_code) from public.role_permissions rp
                     join public.roles r on r.id = rp.role_id
                    where r.organization_id = %L and r.code = 'admin'
                      and rp.permission_code not in ('sales.create', 'stock.adjust')))) $$,
    (select org from ids), (select org from ids), (select org from ids)),
  '6. эзэмшигч Админ үүргээс хоёр эрхийг хасна');
-- Эзэмшигч executive үүрэгтэй ч sales.create-гүй тул хасагдсан эрх үгүй болно
select ok(not app.has_permission((select org from ids), 'stock.adjust'), '7. хассаны дараа үлдэгдэл засах эрхгүй');

select * from finish();
rollback;
