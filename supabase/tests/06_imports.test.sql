-- 1.5 Импорт ба гар оруулга: багц, шалгалт, батлах/буцаах (бараа, үлдэгдэл, борлуулалт), давхардал, эрх, тенант,
-- үлдэгдлийг гараар засах.
begin;
select plan(52);

-- g1 = А-ийн эзэмшигч (admin), g2 = Б-ийн эзэмшигч, g3 = А-ийн кассчин (S01), g4 = А-ийн салбарын менежер (S01)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000a0001', 'owner-a@example.mn'),
  ('00000000-0000-0000-0000-0000000a0002', 'owner-b@example.mn'),
  ('00000000-0000-0000-0000-0000000a0003', 'cash-a@staff.invalid'),
  ('00000000-0000-0000-0000-0000000a0004', 'mgr-a@staff.invalid');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Импорт Маркет","slug":"import-a"}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0002","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Өөр Дэлгүүр","slug":"import-b"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug in ('import-a', 'import-b');
update public.organizations set is_vat_payer = true where slug = 'import-a';

create temp table ids as
select (select id from public.organizations where slug = 'import-a') as org_a,
       (select id from public.organizations where slug = 'import-b') as org_b;
grant select on ids to authenticated;
create temp table st (k text primary key, v jsonb);
grant all on st to authenticated;

insert into public.branches (id, organization_id, code, name)
select '0a000000-0000-0000-0000-0000000000b1'::uuid, org_a, 'S01', 'Төв' from ids
union all select '0a000000-0000-0000-0000-0000000000b2'::uuid, org_a, 'S02', 'Зайсан' from ids;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0001","role":"authenticated"}', true);
select public.create_staff_member((select org_a from ids),
  '{"display_name":"Кассчин","username":"cash","pin":"5938","role":"cashier","branch_id":"0a000000-0000-0000-0000-0000000000b1"}');
select public.create_staff_member((select org_a from ids),
  '{"display_name":"Менежер","username":"mgr","pin":"7314","role":"branch_manager","branch_id":"0a000000-0000-0000-0000-0000000000b1"}');
reset role;
update public.memberships set user_id = '00000000-0000-0000-0000-0000000a0003' where username = 'cash';
update public.memberships set user_id = '00000000-0000-0000-0000-0000000a0004' where username = 'mgr';

-- ---------------------------------------------------------------------
-- Барааны импорт
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0001","role":"authenticated"}', true);

insert into st select 'p1', public.import_create_batch((select org_a from ids), jsonb_build_object(
  'entity', 'products', 'file_name', 'baraa.csv', 'file_sha256', repeat('a', 64), 'total_rows', 4, 'mapping', '{}'));
select ok((select v ? 'id' from st where k = 'p1'), '1. эзэмшигч барааны импортын багц үүсгэнэ');

select is(public.import_stage_rows((select (v ->> 'id')::uuid from st where k = 'p1'), '[
  {"row_no":1,"raw":{"Нэр":"Ногоон цай"},"normalized":{"name":"Ногоон цай","sku":"TEA1","barcode":"8650001","price":"2500","category":"Ундаа","brand":"Ням","unit":"ш"}},
  {"row_no":2,"raw":{"Нэр":"Талх"},"normalized":{"name":"Талх","price":"1800","unit":"ш"}},
  {"row_no":3,"raw":{"Нэр":"Сүү"},"normalized":{"name":"Сүү","sku":"MILK1","price":"12.500₮"}},
  {"row_no":4,"raw":{"Нэр":"Ус"},"normalized":{"name":"Ус","sku":"TEA1"}}
]'::jsonb), 4, '2. 4 мөр хуулагдана');
select is(public.import_stage_rows((select (v ->> 'id')::uuid from st where k = 'p1'),
  '[{"row_no":1,"raw":{},"normalized":{"name":"Давхар"}}]'::jsonb), 0, '3. дахин илгээхэд давхардахгүй');

select is(public.import_validate((select (v ->> 'id')::uuid from st where k = 'p1')),
  '{"done":true,"new":2,"error":2,"update":0,"unchanged":0}'::jsonb, '4. 2 шинэ, 2 алдаатай (үнэ буруу, файл дотор давхар SKU)');
select is((select errors -> 0 ->> 'code' from public.import_rows r join st on st.k = 'p1' and r.batch_id = (st.v ->> 'id')::uuid where r.row_no = 3),
  'bad_money', '5. алдааны код bad_money');
select is((select errors -> 0 ->> 'code' from public.import_rows r join st on st.k = 'p1' and r.batch_id = (st.v ->> 'id')::uuid where r.row_no = 4),
  'dup_in_file', '6. файл дотор давхардсан SKU');

select is(public.import_commit((select (v ->> 'id')::uuid from st where k = 'p1'), 1) ->> 'done', 'false', '7. хэсэгчлэн батлана (1 мөр)');
select is(public.import_commit((select (v ->> 'id')::uuid from st where k = 'p1'), 1) ->> 'done', 'true', '8. дараагийн хэсгээр дуусна');
select is((select status::text from public.import_batches b join st on st.k = 'p1' and b.id = (st.v ->> 'id')::uuid), 'committed', '9. багц батлагдсан');
select is((select op.price from public.open_prices op join public.product_variants v on v.id = op.variant_id where v.sku = 'TEA1'),
  2500.00::numeric, '10. шинэ барааны үнэ');
select is((select count(*)::int from public.barcodes where barcode = '8650001'), 1, '11. бар код нэмэгдсэн');
select is((select c.name from public.products p join public.categories c on c.id = p.category_id where p.name = 'Ногоон цай'),
  'Ундаа', '12. байхгүй ангиллыг үүсгэнэ');
select ok((select v.sku ~ '^P[0-9A-F]{8}$' from public.product_variants v join public.products p on p.id = v.product_id where p.name = 'Талх'),
  '13. SKU-гүй барааны SKU-г автоматаар үүсгэнэ');
select is((select count(*)::int from public.audit_log a where a.entity_type in ('products', 'product_variants', 'barcodes', 'variant_prices')
            and a.organization_id = (select org_a from ids)), 0, '14. бөөн импорт мөр бүрийг аудитад бичихгүй');
select is((select count(*)::int from public.audit_log a where a.action = 'import.commit'
            and a.organization_id = (select org_a from ids)), 1, '15. оронд нь багцын нэг аудит');

-- Ижил файл
select ok((public.import_create_batch((select org_a from ids), jsonb_build_object(
  'entity', 'products', 'file_sha256', repeat('a', 64), 'total_rows', 4))) ? 'duplicate_of', '16. ижил файлыг дахин оруулахад анхааруулна');

-- Шинэчлэх → буцаах
insert into st select 'p2', public.import_create_batch((select org_a from ids), jsonb_build_object(
  'entity', 'products', 'file_sha256', repeat('b', 64), 'total_rows', 2));
select public.import_stage_rows((select (v ->> 'id')::uuid from st where k = 'p2'), '[
  {"row_no":1,"raw":{},"normalized":{"sku":"TEA1","name":"Ногоон цай 100г","price":"3000"}},
  {"row_no":2,"raw":{},"normalized":{"barcode":"8650001","price":"2500"}}
]'::jsonb);
select is(public.import_validate((select (v ->> 'id')::uuid from st where k = 'p2')),
  '{"done":true,"new":0,"error":1,"update":1,"unchanged":0}'::jsonb, '17. SKU-р олж шинэчилнэ; бар кодоор ижил барааг дахин заасан мөр алдаатай');
select is((select normalized #>> '{current,price}' from public.import_rows r join st on st.k = 'p2' and r.batch_id = (st.v ->> 'id')::uuid where r.row_no = 1),
  '2500.00', '18. урьдчилан харахад хуучин үнэ');
select public.import_commit((select (v ->> 'id')::uuid from st where k = 'p2'));
select is((select op.price from public.open_prices op join public.product_variants v on v.id = op.variant_id where v.sku = 'TEA1'),
  3000.00::numeric, '19. үнэ шинэчлэгдсэн');
select is(public.import_rollback((select (v ->> 'id')::uuid from st where k = 'p2')), '{"done":true,"reverted":1,"total":1}'::jsonb, '20. буцаана');
select is((select p.name || ' ' || op.price from public.products p join public.product_variants v on v.product_id = p.id
             join public.open_prices op on op.variant_id = v.id where v.sku = 'TEA1'),
  'Ногоон цай 2500.00', '21. нэр, үнэ хуучин руугаа');
select throws_ok($$ select public.import_rollback((select (v ->> 'id')::uuid from st where k = 'p2')) $$,
  '22023', null, '22. дахин буцаахгүй');

-- ---------------------------------------------------------------------
-- Эрх ба тенант
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0003","role":"authenticated"}', true);
select is((select count(*)::int from public.import_batches), 0, '23. кассчин импортын багц харахгүй');
select is((select count(*)::int from public.import_rows), 0, '24. кассчин импортын мөр харахгүй');
select throws_ok($$ select public.import_create_batch((select org_a from ids), jsonb_build_object(
  'entity', 'products', 'file_sha256', repeat('c', 64), 'total_rows', 1)) $$, '42501', null, '25. кассчин импорт хийхгүй');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0002","role":"authenticated"}', true);
select is((select count(*)::int from public.import_batches), 0, '26. өөр байгууллага харахгүй');
select throws_ok($$ select public.import_commit((select (v ->> 'id')::uuid from st where k = 'p1')) $$,
  '42501', null, '27. өөр байгууллагын багцыг батлахгүй');
select throws_ok($$ select public.import_rollback((select (v ->> 'id')::uuid from st where k = 'p1')) $$,
  '42501', null, '28. өөр байгууллагын багцыг буцаахгүй');
select throws_ok($$ insert into public.import_batches (organization_id, entity, status) values ((select org_b from ids), 'products', 'validated') $$,
  '42501', null, '29. багцыг шууд бичихгүй');

-- ---------------------------------------------------------------------
-- Үлдэгдлийн импорт
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0001","role":"authenticated"}', true);
insert into st select 's1', public.import_create_batch((select org_a from ids), jsonb_build_object(
  'entity', 'stock', 'file_sha256', repeat('d', 64), 'total_rows', 3));
select public.import_stage_rows((select (v ->> 'id')::uuid from st where k = 's1'), '[
  {"row_no":1,"raw":{},"normalized":{"branch":"s01","sku":"TEA1","qty":"40"}},
  {"row_no":2,"raw":{},"normalized":{"branch":"Зайсан","barcode":"8650001","qty":"5"}},
  {"row_no":3,"raw":{},"normalized":{"branch":"S09","sku":"TEA1","qty":"1"}}
]'::jsonb);
select is(public.import_validate((select (v ->> 'id')::uuid from st where k = 's1')),
  '{"done":true,"new":2,"error":1,"update":0,"unchanged":0}'::jsonb, '30. салбарыг код, нэрээр олно; байхгүй салбар алдаа');
select public.import_commit((select (v ->> 'id')::uuid from st where k = 's1'));
select is((select sum(qty) from public.stock_balances sb join public.product_variants v on v.id = sb.variant_id where v.sku = 'TEA1'),
  45::numeric, '31. үлдэгдэл тавигдсан');
select is((select count(*)::int from public.stock_movements where source_type = 'import_batch' and movement_type = 'opening'),
  2, '32. эхний үлдэгдлийн хөдөлгөөн');

-- ---------------------------------------------------------------------
-- Борлуулалтын импорт
-- ---------------------------------------------------------------------
insert into st select 'b1', public.import_create_batch((select org_a from ids), jsonb_build_object(
  'entity', 'sales', 'file_sha256', repeat('e', 64), 'total_rows', 5));
select public.import_stage_rows((select (v ->> 'id')::uuid from st where k = 'b1'), '[
  {"row_no":1,"raw":{},"normalized":{"receipt":"R1","sold_at":"2026-12-10T10:15:00","branch":"S01","sku":"TEA1","qty":"2","price":"2500","payment":"cash"}},
  {"row_no":2,"raw":{},"normalized":{"receipt":"R1","sold_at":"2026-12-10T10:15:00","branch":"S01","sku":"TEA1","qty":"1","price":"2500","discount":"500","payment":"cash"}},
  {"row_no":3,"raw":{},"normalized":{"receipt":"R2","sold_at":"2026-12-10T11:00:00","branch":"S01","sku":"TEA1","qty":"1","price":"2500"}},
  {"row_no":4,"raw":{},"normalized":{"receipt":"R2","sold_at":"2026-12-10T11:00:00","branch":"S01","sku":"NOPE","qty":"1","price":"2500"}},
  {"row_no":5,"raw":{},"normalized":{"receipt":"R3","sold_at":"2026-02-30T11:00:00","branch":"S01","sku":"TEA1","qty":"1","price":"2500"}}
]'::jsonb);
select is(public.import_validate((select (v ->> 'id')::uuid from st where k = 'b1')),
  '{"done":true,"new":2,"error":3,"update":0,"unchanged":0}'::jsonb, '33. алдаатай мөртэй баримтыг бүтнээр нь гаргахгүй');
select is((select errors -> 0 ->> 'code' from public.import_rows r join st on st.k = 'b1' and r.batch_id = (st.v ->> 'id')::uuid where r.row_no = 3),
  'receipt_has_error', '34. баримтын бусад мөр receipt_has_error');
select is((select errors -> 0 ->> 'code' from public.import_rows r join st on st.k = 'b1' and r.batch_id = (st.v ->> 'id')::uuid where r.row_no = 5),
  'bad_date', '35. хуанлид байхгүй огноо');
select is(public.import_commit((select (v ->> 'id')::uuid from st where k = 'b1')) ->> 'done', 'true', '36. борлуулалт батлагдана');
select is((select s.total::text || '/' || s.vat_total || '/' || s.source || '/' || s.business_date
             from public.sales s where s.receipt_no = 'R1'), '7000.00/636.37/import/2026-12-10', '37. баримтын дүн, НӨАТ, эх сурвалж, огноо');
select is((select count(*)::int from public.sale_items i join public.sales s on s.id = i.sale_id where s.receipt_no = 'R1'), 2, '38. 2 мөр');
select is((select amount from public.sale_payments p join public.sales s on s.id = p.sale_id where s.receipt_no = 'R1'), 7000.00::numeric, '39. төлбөр');
select is((select qty from public.stock_balances where branch_id = '0a000000-0000-0000-0000-0000000000b1'), 37::numeric, '40. үлдэгдэл хасагдсан (40 − 3)');
select is((select net::text || '/' || receipts from public.daily_branch_sales where branch_id = '0a000000-0000-0000-0000-0000000000b1' and business_date = '2026-12-10'),
  '7000.00/1', '41. өдрийн нэгтгэл');

-- Өөр файлд ижил баримт → давхардуулахгүй
insert into st select 'b2', public.import_create_batch((select org_a from ids), jsonb_build_object(
  'entity', 'sales', 'file_sha256', repeat('f', 64), 'total_rows', 1));
select public.import_stage_rows((select (v ->> 'id')::uuid from st where k = 'b2'), '[
  {"row_no":1,"raw":{},"normalized":{"receipt":"R1","sold_at":"2026-12-10T10:15:00","branch":"S01","sku":"TEA1","qty":"2","price":"2500"}}
]'::jsonb);
select is(public.import_validate((select (v ->> 'id')::uuid from st where k = 'b2')),
  '{"done":true,"new":0,"error":0,"update":0,"unchanged":1}'::jsonb, '42. өмнө оруулсан баримт «өөрчлөлтгүй»');
select throws_ok($$ select public.import_commit((select (v ->> 'id')::uuid from st where k = 'b2')) $$,
  '22023', null, '43. батлах мөргүй');

-- Кассчин импортын борлуулалтын өртгийг харахгүй (өмнөх RLS хэвээр)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0003","role":"authenticated"}', true);
select throws_ok($$ select unit_cost from public.sale_items limit 1 $$, '42501', null, '44. кассчин өртөг харахгүй');

-- Буцаах
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0001","role":"authenticated"}', true);
select public.import_rollback((select (v ->> 'id')::uuid from st where k = 'b1'));
select is((select status::text from public.sales where receipt_no = 'R1'), 'voided', '45. борлуулалт хүчингүй (устгахгүй)');
select is((select qty from public.stock_balances where branch_id = '0a000000-0000-0000-0000-0000000000b1'), 40::numeric, '46. үлдэгдэл сэргэсэн');
select is((select net from public.daily_branch_sales where branch_id = '0a000000-0000-0000-0000-0000000000b1' and business_date = '2026-12-10'),
  0::numeric, '47. өдрийн нэгтгэлээс хасагдсан');

-- ---------------------------------------------------------------------
-- Үлдэгдэл гараар
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0003","role":"authenticated"}', true);
select throws_ok($$ select public.adjust_stock((select org_a from ids), jsonb_build_object(
  'branch_id', '0a000000-0000-0000-0000-0000000000b1',
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'TEA1'), 'qty', '1')))) $$,
  '42501', null, '48. кассчин үлдэгдэл засахгүй');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000a0004","role":"authenticated"}', true);
select is(public.adjust_stock((select org_a from ids), jsonb_build_object(
  'branch_id', '0a000000-0000-0000-0000-0000000000b1', 'note', 'Тооллого',
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'TEA1'), 'qty', '38')))) ->> 'changed',
  '1', '49. менежер өөрийн салбарын үлдэгдлийг засна');
select is((select qty from public.stock_balances where branch_id = '0a000000-0000-0000-0000-0000000000b1'), 38::numeric, '50. үлдэгдэл = тоолсон тоо');
select throws_ok($$ select public.adjust_stock((select org_a from ids), jsonb_build_object(
  'branch_id', '0a000000-0000-0000-0000-0000000000b2',
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'TEA1'), 'qty', '1')))) $$,
  '42501', null, '51. өөр салбарынхыг засахгүй');
select throws_ok($$ select public.adjust_stock((select org_a from ids), jsonb_build_object(
  'branch_id', '0a000000-0000-0000-0000-0000000000b1',
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select id from public.product_variants where sku = 'TEA1'), 'qty', '-1')))) $$,
  '22023', null, '52. сөрөг тоо хүлээн авахгүй');

reset role;
select * from finish();
rollback;
