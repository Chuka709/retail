-- 1.3 Салбар ба эрх: бүс, салбар, касс, хамрах хүрээ, түр эрх, үүрэг засах, хамгаалалтууд.
begin;
select plan(39);

-- d1 = А-ийн эзэмшигч, d2 = А-ийн удирдлага (имэйл), d3 = Б-ийн эзэмшигч, d4 = А-ийн салбарын менежер (PIN),
-- d5 = А-ийн гишүүн (имэйл, эрхгүй), d6 = А-ийн худалдагч (PIN)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000e0001', 'owner-a@example.mn'),
  ('00000000-0000-0000-0000-0000000e0002', 'exec-a@example.mn'),
  ('00000000-0000-0000-0000-0000000e0003', 'owner-b@example.mn'),
  ('00000000-0000-0000-0000-0000000e0004', 'mgr-a@staff.invalid'),
  ('00000000-0000-0000-0000-0000000e0005', 'member-a@example.mn'),
  ('00000000-0000-0000-0000-0000000e0006', 'cash-a@staff.invalid');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Салбар Маркет","slug":"branch-a"}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0003","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Өөр Сүлжээ","slug":"branch-b"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug in ('branch-a', 'branch-b');
insert into public.memberships (id, organization_id, user_id, status, display_name)
select x.id::uuid, o.id, x.uid::uuid, 'active', x.name
  from public.organizations o,
       (values ('0e000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000e0002', 'Удирдлага'),
               ('0e000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-0000000e0005', 'Гишүүн')) x(id, uid, name)
 where o.slug = 'branch-a';

create temp table ids as
select (select id from public.organizations where slug = 'branch-a') as org_a,
       (select id from public.organizations where slug = 'branch-b') as org_b;
grant select on ids to authenticated;

-- ---------------------------------------------------------------------
-- Бүс, салбар (эзэмшигч, байгууллагын хүрээ)
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0001","role":"authenticated"}', true);

select lives_ok($$
  insert into public.regions (id, organization_id, name) values
    ('0e000000-0000-0000-0000-0000000000f1', (select org_a from ids), 'Улаанбаатар')
$$, '1. эзэмшигч бүс нэмнэ');
select lives_ok($$
  insert into public.branches (id, organization_id, region_id, code, name, lat, lng) values
    ('0e000000-0000-0000-0000-0000000000b1', (select org_a from ids), '0e000000-0000-0000-0000-0000000000f1', 'S01', 'Төв', 47.918, 106.917),
    ('0e000000-0000-0000-0000-0000000000b2', (select org_a from ids), '0e000000-0000-0000-0000-0000000000f1', 'S02', 'Зайсан', 47.880, 106.910),
    ('0e000000-0000-0000-0000-0000000000b3', (select org_a from ids), null, 'S03', 'Дархан', 49.486, 105.922)
$$, '2. эзэмшигч 3 салбар нэмнэ (координаттай)');
select throws_ok($$
  insert into public.branches (organization_id, code, name, lat, lng) values ((select org_a from ids), 'S09', 'Гадаа', 40.0, 106.9)
$$, '23514', null, '3. Монголын хүрээнээс гадуур координат хориотой');
select throws_ok($$
  update public.branches set organization_id = (select org_b from ids) where id = '0e000000-0000-0000-0000-0000000000b3'
$$, '42501', null, '4. салбарыг өөр байгууллага руу зөөхгүй (баганын эрх)');
select lives_ok($$
  insert into public.devices (id, organization_id, branch_id, code, name) values
    ('0e000000-0000-0000-0000-0000000000c1', (select org_a from ids), '0e000000-0000-0000-0000-0000000000b1', 'K1', 'Касс 1'),
    ('0e000000-0000-0000-0000-0000000000c2', (select org_a from ids), '0e000000-0000-0000-0000-0000000000b2', 'K1', 'Касс 1')
$$, '5. касс нэмнэ');
select throws_ok($$
  update public.devices set receipt_seq = 999 where id = '0e000000-0000-0000-0000-0000000000c1'
$$, '42501', null, '6. баримтын дугаарыг клиент өөрчлөхгүй');
select results_eq($$ select count(*)::int from public.branches $$, $$ values (3) $$, '7. эзэмшигч бүх салбарыг харна');

-- PIN ажилтнууд: менежер S01, худалдагч S02
select public.create_staff_member((select org_a from ids),
  '{"display_name":"Менежер","username":"mgr","pin":"4827","role":"branch_manager","branch_id":"0e000000-0000-0000-0000-0000000000b1"}');
select public.create_staff_member((select org_a from ids),
  '{"display_name":"Худалдагч","username":"cash","pin":"5938","role":"cashier","branch_id":"0e000000-0000-0000-0000-0000000000b2"}');
reset role;
update public.memberships set user_id = '00000000-0000-0000-0000-0000000e0004' where username = 'mgr';
update public.memberships set user_id = '00000000-0000-0000-0000-0000000e0006' where username = 'cash';

-- ---------------------------------------------------------------------
-- Тенант хоорондын тусгаарлалт
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0003","role":"authenticated"}', true);
select is((select count(*)::int from public.branches where organization_id = (select org_a from ids)), 0,
  '8. Б-ийн админ А-ийн салбарыг харахгүй');
select is((select count(*)::int from public.devices where organization_id = (select org_a from ids)), 0,
  '9. Б-ийн админ А-ийн кассыг харахгүй');
select throws_ok($$
  insert into public.branches (organization_id, code, name) values ((select org_a from ids), 'X1', 'Хулгай')
$$, '42501', null, '10. Б-ийн админ А-д салбар нэмэхгүй');
select throws_ok($$
  insert into public.regions (organization_id, name) values ((select org_a from ids), 'Хулгай')
$$, '42501', null, '11. Б-ийн админ А-д бүс нэмэхгүй');
select throws_ok($$ select public.save_role((select org_a from ids), '{"name":"Хулгай","permissions":["dashboard.view"]}') $$,
  '42501', null, '12. Б-ийн админ А-д үүрэг үүсгэхгүй');
select throws_ok(
  $$ select public.assign_role((select org_a from ids),
       '{"membership_id":"0e000000-0000-0000-0000-0000000000a5","role_id":"00000000-0000-0000-0000-000000000000"}') $$,
  '42501', null, '13. Б-ийн админ А-д үүрэг оноохгүй');

-- ---------------------------------------------------------------------
-- Салбарын менежер: зөвхөн өөрийн салбар
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0004","role":"authenticated"}', true);
select results_eq($$ select code from public.branches order by code $$, $$ values ('S01') $$,
  '14. салбарын менежер зөвхөн өөрийн салбарыг харна');
select results_eq($$ select id from public.devices $$, $$ values ('0e000000-0000-0000-0000-0000000000c1'::uuid) $$,
  '15. менежер зөвхөн өөрийн салбарын кассыг харна');
select lives_ok($$
  insert into public.devices (organization_id, branch_id, code, name) values
    ((select organization_id from public.branches where code = 'S01'), '0e000000-0000-0000-0000-0000000000b1', 'K2', 'Касс 2')
$$, '16. менежер өөрийн салбарт касс нэмнэ');
select throws_ok($$
  insert into public.devices (organization_id, branch_id, code, name) values
    ((select organization_id from public.branches where code = 'S01'), '0e000000-0000-0000-0000-0000000000b2', 'K2', 'Касс 2')
$$, '42501', null, '17. менежер өөр салбарт касс нэмэхгүй');
select throws_ok($$ update public.branches set name = 'Шинэ нэр' where code = 'S01' $$,
  '42501', null, '18. менежер салбарын мэдээлэл засахгүй (branches.manage байхгүй)');
select throws_ok($$ insert into public.role_assignments (organization_id, membership_id, role_id)
                    select organization_id, id, (select id from public.roles where code = 'cashier' and organization_id = memberships.organization_id)
                      from public.memberships where username = 'mgr' $$,
  '42501', null, '19. role_assignments-д шууд бичихгүй (зөвхөн RPC)');

-- ---------------------------------------------------------------------
-- Үүрэг оноох: бүсийн хүрээ, түр эрх
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0001","role":"authenticated"}', true);
select lives_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', '0e000000-0000-0000-0000-0000000000a2',
    'role_id', (select id from public.roles where organization_id = %L and code = 'executive'),
    'region_id', '0e000000-0000-0000-0000-0000000000f1',
    'valid_until', (now() + interval '1 day')::text)) $$, (select org_a from ids), (select org_a from ids)),
  '20. эзэмшигч удирдлагад бүсийн хүрээтэй түр эрх өгнө');
select throws_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', '0e000000-0000-0000-0000-0000000000a2',
    'role_id', (select id from public.roles where organization_id = %L and code = 'executive'),
    'region_id', '0e000000-0000-0000-0000-0000000000f1')) $$, (select org_a from ids), (select org_a from ids)),
  'P0001', null, '21. ижил үүрэг, ижил хүрээг давхар оноохгүй');
select throws_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', (select id from public.memberships where user_id = '00000000-0000-0000-0000-0000000e0001'),
    'role_id', (select id from public.roles where organization_id = %L and code = 'cashier'))) $$,
    (select org_a from ids), (select org_a from ids)),
  'P0001', null, '22. өөртөө эрх өгөхгүй');
select throws_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', (select id from public.memberships where username = 'cash'),
    'role_id', (select id from public.roles where organization_id = %L and code = 'admin'))) $$,
    (select org_a from ids), (select org_a from ids)),
  'P0001', null, '23. PIN-тэй дансанд админ үүрэг өгөхгүй');
select throws_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', '0e000000-0000-0000-0000-0000000000a5',
    'role_id', (select id from public.roles where organization_id = %L and code = 'executive'),
    'valid_until', (now() - interval '1 hour')::text)) $$, (select org_a from ids), (select org_a from ids)),
  'P0001', null, '24. өнгөрсөн хугацаатай түр эрх өгөхгүй');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0002","role":"authenticated"}', true);
select results_eq($$ select code from public.branches order by code $$, $$ values ('S01'), ('S02') $$,
  '25. бүсийн удирдлага зөвхөн бүсийнхээ салбарыг харна');

reset role;
update public.role_assignments set valid_from = now() - interval '2 days', valid_until = now() - interval '1 day'
 where membership_id = '0e000000-0000-0000-0000-0000000000a2';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0002","role":"authenticated"}', true);
select is((select count(*)::int from public.branches), 0, '26. хугацаа дууссан түр эрхээр салбар харагдахгүй');
select ok(not app.has_permission((select org_a from ids), 'dashboard.view', '0e000000-0000-0000-0000-0000000000b1'),
  '27. хугацаа дууссан эрх has_permission-д тооцогдохгүй');

-- ---------------------------------------------------------------------
-- Өөрт байхгүй эрхийг бусдад өгөхгүй
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0001","role":"authenticated"}', true);
select ok((public.save_role((select org_a from ids), '{"name":"Хүний нөөц","permissions":["members.manage","dashboard.view"]}') ->> 'id') is not null,
  '28. эзэмшигч шинэ үүрэг үүсгэнэ');
select lives_ok($$ select public.save_role((select org_a from ids), '{"name":"Касс+","permissions":["sales.create"]}') $$,
  '29. roles.manage эзэмшигч өөрт байхгүй зөвшөөрөлтэй үүрэг ч тодорхойлно');
select throws_ok($$ select public.save_role((select org_a from ids), '{"name":"хүний НӨӨЦ","permissions":["dashboard.view"]}') $$,
  'P0001', null, '30. ижил нэртэй үүрэг үүсгэхгүй');
select lives_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', '0e000000-0000-0000-0000-0000000000a2',
    'role_id', (select id from public.roles where organization_id = %L and name = 'Хүний нөөц'))) $$,
    (select org_a from ids), (select org_a from ids)),
  '31. удирдлагад «Хүний нөөц» үүрэг өгнө');
select lives_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', '0e000000-0000-0000-0000-0000000000a5',
    'role_id', (select id from public.roles where organization_id = %L and code = 'cashier'),
    'branch_id', '0e000000-0000-0000-0000-0000000000b1')) $$,
    (select org_a from ids), (select org_a from ids)),
  '31б. админ (roles.manage) өөрт sales.create байхгүй ч худалдагчийн үүрэг олгоно');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0002","role":"authenticated"}', true);
select throws_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', '0e000000-0000-0000-0000-0000000000a5',
    'role_id', (select id from public.roles where organization_id = %L and code = 'admin'))) $$,
    (select org_a from ids), (select org_a from ids)),
  '42501', null, '32. members.manage-тэй ч өөрт байхгүй эрх (админ) өгөхгүй');
select lives_ok(format($$ select public.assign_role(%L, jsonb_build_object(
    'membership_id', '0e000000-0000-0000-0000-0000000000a5',
    'role_id', (select id from public.roles where organization_id = %L and name = 'Хүний нөөц'),
    'branch_id', '0e000000-0000-0000-0000-0000000000b3')) $$,
    (select org_a from ids), (select org_a from ids)),
  '33. өөрт байгаа эрхийг салбарын хүрээнд өгнө');

-- ---------------------------------------------------------------------
-- Сүүлчийн админ, системийн үүрэг, PIN ажилтны үүрэгт удирдлагын эрх
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0001","role":"authenticated"}', true);
select throws_ok(format($$ select public.save_role(%L, jsonb_build_object(
    'id', (select id from public.roles where organization_id = %L and code = 'admin'),
    'name', 'Админ', 'permissions', jsonb_build_array('dashboard.view', 'members.manage'))) $$,
    (select org_a from ids), (select org_a from ids)),
  'P0001', null, '34. сүүлчийн админы roles.manage-ийг хасахгүй');
select throws_ok(format($$ select public.save_role(%L, jsonb_build_object(
    'id', (select id from public.roles where organization_id = %L and code = 'branch_manager'),
    'name', 'Салбарын менежер',
    'permissions', (select jsonb_agg(permission_code) || '["members.manage"]'::jsonb from public.role_permissions
                     where role_id = (select id from public.roles where organization_id = %L and code = 'branch_manager')))) $$,
    (select org_a from ids), (select org_a from ids), (select org_a from ids)),
  'P0001', null, '35. PIN менежерт оноосон үүрэгт members.manage нэмэхгүй');
select throws_ok(format($$ select public.archive_role((select id from public.roles where organization_id = %L and code = 'cashier')) $$,
    (select org_a from ids)),
  'P0001', null, '36. системийн үүргийг архивлахгүй');

-- Оноолт зогсоох: «Хүний нөөц»-ийг удирдлагаас авна → дараа нь гишүүнээс ч авна → архивлана
select lives_ok($$ select public.end_role_assignment(ra.id) from public.role_assignments ra
                    join public.roles r on r.id = ra.role_id
                   where r.name = 'Хүний нөөц' $$,
  '37. оноолтыг зогсооно');
select lives_ok(format($$ select public.archive_role((select id from public.roles where organization_id = %L and name = 'Хүний нөөц')) $$,
    (select org_a from ids)),
  '38. ашиглагдахгүй болсон өөрийн үүргийг архивлана');

select * from finish();
rollback;
