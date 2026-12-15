-- Админ үүрэг тооллого эхлүүлж, тоолох эрхтэй; хасах боломжтой.
begin;
select plan(5);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000c1001', 'owner-c@example.mn');

select ok(exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                   where r.organization_id is null and r.code = 'admin' and rp.permission_code = 'stock.count'),
  '1. системийн Админ загварт stock.count бий');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c1001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Тооллого Эрх","slug":"count-c"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug = 'count-c';
create temp table ids as select (select id from public.organizations where slug = 'count-c') as org;
grant select on ids to authenticated;

select ok(not exists (select 1 from public.roles r
                       where r.code = 'admin' and r.is_system and r.archived_at is null
                         and not exists (select 1 from public.role_permissions rp
                                          where rp.role_id = r.id and rp.permission_code = 'stock.count')),
  '2. идэвхтэй бүх Админ үүрэгт stock.count бий');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c1001","role":"authenticated"}', true);
select ok(app.has_permission((select org from ids), 'stock.count'), '3. шинэ байгууллагын эзэмшигч (Админ) тоолно');

select lives_ok(format($$ select public.save_role(%L, jsonb_build_object(
    'id', (select id from public.roles where organization_id = %L and code = 'admin'),
    'name', 'Админ',
    'permissions', (select jsonb_agg(rp.permission_code) from public.role_permissions rp
                     join public.roles r on r.id = rp.role_id
                    where r.organization_id = %L and r.code = 'admin'
                      and rp.permission_code <> 'stock.count'))) $$,
    (select org from ids), (select org from ids), (select org from ids)),
  '4. эзэмшигч Админ үүргээс тоолох эрхийг хасна');
select ok(not app.has_permission((select org from ids), 'stock.count'), '5. хассаны дараа тоолох эрхгүй');

select * from finish();
rollback;
