-- Админ үүрэг кассанд суух эрхтэй: ээлж, буцаалт, хөнгөлөлт (20261225000100).
begin;
select plan(4);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000e0001', 'owner-e@example.mn');

select is((select count(*)::int from public.role_permissions rp join public.roles r on r.id = rp.role_id
            where r.organization_id is null and r.code = 'admin'
              and rp.permission_code in ('shift.manage', 'sales.refund', 'sales.discount')), 3,
  '1. системийн Админ загварт ээлж, буцаалт, хөнгөлөлт бий');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Касс Админ","slug":"pos-admin-e"}');
reset role;
create temp table ids as select (select id from public.organizations where slug = 'pos-admin-e') as org;
grant select on ids to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0001","role":"authenticated"}', true);
select ok(app.has_permission((select org from ids), 'shift.manage'), '2. шинэ байгууллагын эзэмшигч ээлж нээнэ');
select ok(app.has_permission((select org from ids), 'sales.refund'), '3. эзэмшигч буцаалт хийнэ');
reset role;
-- permission_limit дотоод функц (хэрэглэгчид эрхгүй); JWT claims хэвээр тул эзэмшигчийн нэрээр тооцно
select ok(app.has_permission((select org from ids), 'sales.discount')
          and app.permission_limit((select org from ids), 'sales.discount', null, 'max_pct') is null,
  '4. эзэмшигч хязгааргүй хөнгөлөлт өгнө');
select * from finish();
rollback;
