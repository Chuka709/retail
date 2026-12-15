-- 1.4 Каталог: ангиллын мод, бараа/хувилбар/бар код, үнэ ба түүх, хайлт (кирилл+латин), эрх, тенант.
begin;
select plan(43);

-- f1 = А-ийн эзэмшигч, f2 = Б-ийн эзэмшигч, f3 = А-ийн каталогч (catalog.manage, price.update-гүй), f4 = А-ийн худалдагч (PIN)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000f0001', 'owner-a@example.mn'),
  ('00000000-0000-0000-0000-0000000f0002', 'owner-b@example.mn'),
  ('00000000-0000-0000-0000-0000000f0003', 'catalog-a@example.mn'),
  ('00000000-0000-0000-0000-0000000f0004', 'cash-a@staff.invalid');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Каталог Маркет","slug":"catalog-a"}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0002","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Өөр Дэлгүүр","slug":"catalog-b"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug in ('catalog-a', 'catalog-b');

create temp table ids as
select (select id from public.organizations where slug = 'catalog-a') as org_a,
       (select id from public.organizations where slug = 'catalog-b') as org_b,
       (select u.id from public.units u join public.organizations o on o.id = u.organization_id
         where o.slug = 'catalog-a' and u.code = 'ш') as unit_pc,
       (select u.id from public.units u join public.organizations o on o.id = u.organization_id
         where o.slug = 'catalog-a' and u.code = 'хайрцаг') as unit_box,
       (select u.id from public.units u join public.organizations o on o.id = u.organization_id
         where o.slug = 'catalog-b' and u.code = 'ш') as unit_b;
grant select on ids to authenticated;

insert into public.branches (id, organization_id, code, name)
select '0f000000-0000-0000-0000-0000000000b1'::uuid, org_a, 'S01', 'Төв' from ids
union all select '0f000000-0000-0000-0000-0000000000b2'::uuid, org_a, 'S02', 'Зайсан' from ids;

-- Каталогч: зөвхөн catalog.manage
insert into public.memberships (id, organization_id, user_id, status, display_name)
select '0f000000-0000-0000-0000-0000000000a3'::uuid, org_a, '00000000-0000-0000-0000-0000000f0003'::uuid, 'active', 'Каталогч' from ids;
insert into public.roles (id, organization_id, code, name)
select '0f000000-0000-0000-0000-0000000000e1'::uuid, org_a, 'catalog_only', 'Каталогч' from ids;
insert into public.role_permissions (role_id, permission_code) values ('0f000000-0000-0000-0000-0000000000e1', 'catalog.manage');
insert into public.role_assignments (organization_id, membership_id, role_id)
select org_a, '0f000000-0000-0000-0000-0000000000a3'::uuid, '0f000000-0000-0000-0000-0000000000e1'::uuid from ids;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0001","role":"authenticated"}', true);
select public.create_staff_member((select org_a from ids),
  '{"display_name":"Худалдагч","username":"cash","pin":"5938","role":"cashier","branch_id":"0f000000-0000-0000-0000-0000000000b1"}');
reset role;
update public.memberships set user_id = '00000000-0000-0000-0000-0000000f0004' where username = 'cash';

-- ---------------------------------------------------------------------
-- Ангиллын мод, брэнд
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0001","role":"authenticated"}', true);

select lives_ok($$
  insert into public.categories (id, organization_id, parent_id, name)
  select x.id::uuid, org_a, x.parent::uuid, x.name from ids,
    (values ('0f000000-0000-0000-0000-0000000000c1', null, 'Хувцас'),
            ('0f000000-0000-0000-0000-0000000000c2', '0f000000-0000-0000-0000-0000000000c1', 'Эрэгтэй'),
            ('0f000000-0000-0000-0000-0000000000c3', '0f000000-0000-0000-0000-0000000000c2', 'Цамц'),
            ('0f000000-0000-0000-0000-0000000000c4', '0f000000-0000-0000-0000-0000000000c3', 'Урт ханцуй'),
            ('0f000000-0000-0000-0000-0000000000c5', null, 'Хүнс')) x(id, parent, name)
$$, '1. эзэмшигч 4 түвшний ангилал нэмнэ');
select throws_ok($$
  insert into public.categories (organization_id, parent_id, name)
  select org_a, '0f000000-0000-0000-0000-0000000000c4', 'Тав дахь' from ids
$$, '22023', null, '2. 5 дахь түвшин хориотой');
select throws_ok($$
  update public.categories set parent_id = '0f000000-0000-0000-0000-0000000000c3' where id = '0f000000-0000-0000-0000-0000000000c1'
$$, '22023', null, '3. ангиллыг өөрийн дэд ангилалд оруулахгүй (давталт)');
select throws_ok($$
  with c6 as (insert into public.categories (id, organization_id, parent_id, name)
              select '0f000000-0000-0000-0000-0000000000c6'::uuid, org_a, '0f000000-0000-0000-0000-0000000000c5', 'Сүү' from ids
              returning id)
  update public.categories set parent_id = (select id from c6) where id = '0f000000-0000-0000-0000-0000000000c2'
$$, '22023', null, '4. дэд модтой нь зөөхөд 4 түвшнээс хэтрэхгүй');
select throws_ok($$
  insert into public.categories (organization_id, parent_id, name) select org_a, null, 'хувцас' from ids
$$, '23505', null, '5. ах дүү ангиллын нэр давтагдахгүй');
select lives_ok($$
  insert into public.brands (id, organization_id, name) select '0f000000-0000-0000-0000-0000000000d1'::uuid, org_a, 'Гоёл' from ids
$$, '6. брэнд нэмнэ');

-- ---------------------------------------------------------------------
-- Бараа хадгалах
-- ---------------------------------------------------------------------
create temp table p1 on commit drop as
select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Цамц хөвөн', 'kind', 'goods', 'base_unit_id', (select unit_pc from ids),
  'category_id', '0f000000-0000-0000-0000-0000000000c4', 'brand_id', '0f000000-0000-0000-0000-0000000000d1',
  'vat_type', 'standard', 'city_tax_applies', false, 'track_stock', true,
  'units', jsonb_build_array(jsonb_build_object('unit_id', (select unit_box from ids), 'factor', 24)),
  'variants', jsonb_build_array(
    jsonb_build_object('sku', 'ts-001', 'name', 'Цагаан / M', 'attributes', '{"өнгө":"цагаан","размер":"M"}',
                       'barcodes', jsonb_build_array('8650000000011'), 'price', '25000.00'),
    jsonb_build_object('sku', 'TS-002', 'name', 'Хар / L', 'barcodes', jsonb_build_array('8650000000028'),
                       'price', '27000')))) as id;
select isnt((select id from p1), null, '7. бараа 2 хувилбартай хадгалагдана');
select results_eq($$ select sku, is_default from public.product_variants where product_id = (select id from p1) order by sku $$,
  $$ values ('TS-001'::text, true), ('TS-002', false) $$, '8. SKU том үсгээр, эхнийх нь үндсэн');
select is((select factor from public.product_units where product_id = (select id from p1)), 24.0000::numeric(14,4),
  '9. 1 хайрцаг = 24 ш');

select throws_ok($$ select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Өөр цамц', 'base_unit_id', (select unit_pc from ids),
  'variants', jsonb_build_array(jsonb_build_object('sku', 'X-1', 'barcodes', jsonb_build_array('8650000000011'))))) $$,
  '23505', null, '10. бар код байгууллага дотор давтагдахгүй');
select throws_ok($$ select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Өөр цамц', 'base_unit_id', (select unit_pc from ids),
  'variants', jsonb_build_array(jsonb_build_object('sku', 'ts-002')))) $$,
  '23505', null, '11. SKU давтагдахгүй (том жижиг үсэг ялгахгүй)');
select throws_ok($$ select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Багц', 'kind', 'bundle', 'base_unit_id', (select unit_pc from ids), 'variants', '[{}]'::jsonb)) $$,
  '22023', null, '12. багц төрлийг 1.4-т хадгалахгүй');
select throws_ok($$ select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Хулгай', 'base_unit_id', (select unit_b from ids), 'variants', '[{}]'::jsonb)) $$,
  '22023', null, '13. өөр байгууллагын нэгж хэрэглэхгүй');
select ok((select sku from public.product_variants v join public.products pr on pr.id = v.product_id
            where pr.name = 'Ус' limit 1) is null
          and public.upsert_product((select org_a from ids), jsonb_build_object(
            'name', 'Ус 0.5л', 'kind', 'service', 'base_unit_id', (select unit_pc from ids), 'track_stock', true,
            'variants', '[{"price":"1500"}]'::jsonb)) is not null,
  '14. SKU хоосон бол автоматаар үүснэ');
select is((select track_stock from public.products where name = 'Ус 0.5л'), false, '15. үйлчилгээ үлдэгдэл хөтлөхгүй');

-- ---------------------------------------------------------------------
-- Хайлт
-- ---------------------------------------------------------------------
select is((public.search_products((select org_a from ids), '{"q":"tsamts"}') -> 'items' -> 0 ->> 'name'), 'Цамц хөвөн',
  '16. «tsamts» гэж хайхад «Цамц хөвөн» олдоно');
select is((public.search_products((select org_a from ids), '{"q":"ЦАМЦ"}') -> 'items' -> 0 ->> 'name'), 'Цамц хөвөн',
  '17. том үсгээр хайхад олдоно');
select is((public.search_products((select org_a from ids), '{"q":"8650000000028"}') -> 'items' -> 0 ->> 'name'), 'Цамц хөвөн',
  '18. бар кодоор олдоно');
select is((public.search_products((select org_a from ids), '{"q":"ts-002"}') -> 'items' -> 0 ->> 'name'), 'Цамц хөвөн',
  '19. SKU-гаар олдоно');
select is(jsonb_array_length(public.search_products((select org_a from ids),
            '{"category_id":"0f000000-0000-0000-0000-0000000000c1"}') -> 'items'), 1,
  '20. эцэг ангиллаар шүүхэд дэд ангиллын бараа орно');
select is((public.search_products((select org_a from ids), '{"q":"tsamts"}') -> 'items' -> 0 ->> 'price_max')::numeric, 27000.00,
  '21. жагсаалтад үнийн муж');
select is(jsonb_array_length(public.search_products((select org_a from ids), '{"q":"%"}') -> 'items'), 0,
  '22. LIKE тэмдэгт бүгдийг олохгүй');
select is((public.search_products((select org_a from ids), '{"limit":1}') ->> 'has_more')::boolean, true,
  '23. хуудаслалт has_more');

-- ---------------------------------------------------------------------
-- Үнэ ба түүх
-- ---------------------------------------------------------------------
select ok(public.upsert_product((select org_a from ids), jsonb_build_object(
  'id', (select id from p1), 'name', 'Цамц хөвөн', 'base_unit_id', (select unit_pc from ids),
  'variants', jsonb_build_array(
    jsonb_build_object('id', (select id from public.product_variants where sku = 'TS-001'), 'sku', 'TS-001',
                       'barcodes', jsonb_build_array('8650000000011'), 'price', '26000')))) = (select id from p1),
  '24. засварлах: үнэ өөрчилж, 2-р хувилбарыг хасна');
select results_eq($$ select price, upper_inf(valid) from public.variant_prices
                      where variant_id = (select id from public.product_variants where sku = 'TS-001') order by lower(valid) $$,
  $$ values (25000.00::numeric(14,2), false), (26000.00, true) $$, '25. үнийн түүх: хуучин нь хаагдсан');
select isnt((select archived_at from public.product_variants where sku = 'TS-002'), null, '26. хасагдсан хувилбар архивлагдсан');
select is((select count(*)::int from public.barcodes where barcode = '8650000000028'), 0, '27. архивласан хувилбарын бар код чөлөөлөгдсөн');

select ok(public.set_variant_price((select org_a from ids), jsonb_build_object(
  'variant_id', (select id from public.product_variants where sku = 'TS-001'),
  'branch_id', '0f000000-0000-0000-0000-0000000000b2', 'price', '24000')), '28. салбарын тусгай үнэ');
select results_eq($$ select branch_id, price from public.variant_prices
                      where variant_id = (select id from public.product_variants where sku = 'TS-001') and upper_inf(valid)
                      order by branch_id nulls first $$,
  $$ values (null::uuid, 26000.00::numeric(14,2)), ('0f000000-0000-0000-0000-0000000000b2'::uuid, 24000.00::numeric(14,2)) $$,
  '29. үндсэн үнэ + салбарын тусгай үнэ');
select ok(public.set_variant_price((select org_a from ids), jsonb_build_object(
  'variant_id', (select id from public.product_variants where sku = 'TS-001'),
  'branch_id', '0f000000-0000-0000-0000-0000000000b2', 'price', null)), '30. тусгай үнийг хасна');
select is((select count(*)::int from public.variant_prices where branch_id = '0f000000-0000-0000-0000-0000000000b2'
             and upper_inf(valid)), 0,
  '31. хассаны дараа салбарт тусгай үнэ үлдэхгүй (үндсэн үнэ үйлчилнэ)');
select throws_ok($$ insert into public.variant_prices (organization_id, variant_id, price, valid)
  select org_a, (select id from public.product_variants where sku = 'TS-001'), 1, tstzrange(now() + interval '1 year', null) from ids $$,
  '42501', null, '32. үнийн мөрийг шууд бичихгүй (зөвхөн RPC)');
select throws_ok($$ update public.products set organization_id = (select org_b from ids) where name = 'Цамц хөвөн' $$,
  '42501', null, '33. барааг өөр байгууллага руу зөөхгүй (баганын эрх)');

-- ---------------------------------------------------------------------
-- Каталогч: бараа засна, үнэ өөрчлөхгүй
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0003","role":"authenticated"}', true);
select throws_ok($$ select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Шинэ бараа', 'base_unit_id', (select unit_pc from ids), 'variants', '[{"price":"100"}]'::jsonb)) $$,
  '42501', null, '34. price.update-гүй хүн үнэ тавихгүй');
select lives_ok($$ select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Шинэ бараа', 'base_unit_id', (select unit_pc from ids), 'variants', '[{}]'::jsonb)) $$,
  '35. price.update-гүй хүн үнэгүй бараа нэмнэ');

-- ---------------------------------------------------------------------
-- Худалдагч: каталог, үнийг харна; засахгүй; өртөг харахгүй
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0004","role":"authenticated"}', true);
select is((public.search_products((select org_a from ids), '{"q":"tsamts"}') -> 'items' -> 0 ->> 'price_min')::numeric, 26000.00,
  '36. худалдагч бараа, үнийг харна');
select throws_ok($$ select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Хулгай', 'base_unit_id', (select unit_pc from ids), 'variants', '[{}]'::jsonb)) $$,
  '42501', null, '37. худалдагч бараа нэмэхгүй');
select throws_ok($$ select avg_cost from public.stock_balances $$, '42501', null, '38. худалдагч өртөг харахгүй');
select ok((select count(*) from public.open_prices where product_id =
            (select product_id from public.product_variants where sku = 'TS-001')) >= 1,
  '41. худалдагч барааны одоогийн үнийг харна');
select is(public.search_products((select org_a from ids), '{"q":"hovon  ЦАМЦ"}') -> 'items' -> 0 ->> 'name', 'Цамц хөвөн',
  '43. үгийн дараалал хамаагүй, кирилл латин холимог');

-- ---------------------------------------------------------------------
-- Тенант хоорондын тусгаарлалт
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f0002","role":"authenticated"}', true);
select is(jsonb_array_length(public.search_products((select org_a from ids), '{}') -> 'items')
          + (select count(*)::int from public.products) + (select count(*)::int from public.variant_prices)
          + (select count(*)::int from public.open_prices),
  0, '39. Б-ийн эзэмшигч А-ийн каталогийг харахгүй');
select throws_ok($$ select public.set_variant_price((select org_a from ids), jsonb_build_object(
  'variant_id', (select id from public.product_variants where sku = 'TS-001'), 'price', '1')) $$,
  '42501', null, '40. Б-ийн эзэмшигч А-ийн үнийг өөрчлөхгүй');
set local role anon;
select throws_ok($$ select 1 from public.open_prices limit 1 $$, '42501', null, '42. нэвтрээгүй (anon) үнэ харахгүй');
reset role;

select * from finish();
rollback;
