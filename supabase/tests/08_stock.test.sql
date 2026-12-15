-- 1.6 Үлдэгдэл: орлого, зарлага, давхардал, жигнэсэн өртөг, доод хэмжээ, жагсаалт, өдрийн үлдэгдэл, тооллого,
-- эрх ба тенант.
begin;
select plan(50);

-- h1 = А-ийн эзэмшигч (admin), h2 = Б-ийн эзэмшигч, h3 = А-ийн кассчин (S01), h4 = А-ийн салбарын менежер (S01)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000b0001', 'owner-a@stock.mn'),
  ('00000000-0000-0000-0000-0000000b0002', 'owner-b@stock.mn'),
  ('00000000-0000-0000-0000-0000000b0003', 'cash-a@staff.invalid'),
  ('00000000-0000-0000-0000-0000000b0004', 'mgr-a@staff.invalid');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Үлдэгдэл Маркет","slug":"stock-a"}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0002","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Өөр Агуулах","slug":"stock-b"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug in ('stock-a', 'stock-b');

create temp table ids as
select (select id from public.organizations where slug = 'stock-a') as org_a,
       (select id from public.organizations where slug = 'stock-b') as org_b,
       '0b000000-0000-0000-0000-0000000000b1'::uuid as s01,
       '0b000000-0000-0000-0000-0000000000b2'::uuid as s02,
       '0b000000-0000-0000-0000-0000000000b9'::uuid as sb1,
       (select (clock_timestamp() at time zone 'Asia/Ulaanbaatar')::date) as today;
grant select on ids to authenticated;
create temp table st (k text primary key, v jsonb);
grant all on st to authenticated;

insert into public.branches (id, organization_id, code, name)
select s01, org_a, 'S01', 'Төв' from ids
union all select s02, org_a, 'S02', 'Зайсан' from ids
union all select sb1, org_b, 'B01', 'Б салбар' from ids;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
select public.create_staff_member((select org_a from ids), jsonb_build_object(
  'display_name', 'Кассчин', 'username', 'scash', 'pin', '5938', 'role', 'cashier', 'branch_id', (select s01 from ids)));
select public.create_staff_member((select org_a from ids), jsonb_build_object(
  'display_name', 'Менежер', 'username', 'smgr', 'pin', '7314', 'role', 'branch_manager', 'branch_id', (select s01 from ids)));
reset role;
update public.memberships set user_id = '00000000-0000-0000-0000-0000000b0003' where username = 'scash';
update public.memberships set user_id = '00000000-0000-0000-0000-0000000b0004' where username = 'smgr';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
insert into st select 'unit', to_jsonb((select u.id from public.units u where u.organization_id = (select org_a from ids) and u.code = 'ш'));
insert into st select 'p1', to_jsonb(public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Ногоон цай', 'base_unit_id', (select v #>> '{}' from st where k = 'unit'),
  'variants', jsonb_build_array(jsonb_build_object('sku', 'TEA-1', 'barcodes', jsonb_build_array('8650000000101'))))));
insert into st select 'p2', to_jsonb(public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Талх', 'base_unit_id', (select v #>> '{}' from st where k = 'unit'),
  'variants', jsonb_build_array(jsonb_build_object('sku', 'BRD-1')))));
insert into st select 'svc', to_jsonb(public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Хүргэлт', 'kind', 'service', 'track_stock', false, 'base_unit_id', (select v #>> '{}' from st where k = 'unit'),
  'variants', jsonb_build_array(jsonb_build_object('sku', 'SVC-1')))));
reset role;
create temp table vids as
select (select id from public.product_variants where sku = 'TEA-1') as tea,
       (select id from public.product_variants where sku = 'BRD-1') as brd,
       (select id from public.product_variants where sku = 'SVC-1') as svc,
       '0b000000-0000-0000-0000-00000000d001'::uuid as doc1;
grant select on vids to authenticated;

-- ---------------------------------------------------------------------
-- Орлого, зарлага
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);

select is(public.post_stock_document((select org_a from ids), jsonb_build_object(
  'id', (select doc1 from vids), 'kind', 'receipt', 'branch_id', (select s01 from ids), 'supplier', 'Ням ХХК',
  'reference', 'П-102', 'lines', jsonb_build_array(
    jsonb_build_object('variant_id', (select tea from vids), 'qty', 10, 'unit_cost', 1000),
    jsonb_build_object('variant_id', (select brd from vids), 'qty', 5)))) ->> 'lines', '2',
  '1. эзэмшигч 2 мөртэй орлого авна');
select is(public.post_stock_document((select org_a from ids), jsonb_build_object(
  'id', (select doc1 from vids), 'kind', 'receipt', 'branch_id', (select s01 from ids), 'lines', jsonb_build_array(
    jsonb_build_object('variant_id', (select tea from vids), 'qty', 10)))) ->> 'duplicate', 'true',
  '2. ижил id-тай давтан илгээлт давхардахгүй');
select is(public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s01 from ids), 'lines', jsonb_build_array(
    jsonb_build_object('variant_id', (select tea from vids), 'qty', 10, 'unit_cost', '2000.00')))) ->> 'lines', '1',
  '3. хоёр дахь орлого');
reset role;
select is((select qty from public.stock_balances where branch_id = (select s01 from ids) and variant_id = (select tea from vids)),
  20.000::numeric, '4. үлдэгдэл 10 + 10 = 20 (давтан илгээлт тоологдоогүй)');
select is((select avg_cost from public.stock_balances where branch_id = (select s01 from ids) and variant_id = (select tea from vids)),
  1500.0000::numeric, '5. жигнэсэн дундаж өртөг (10×1000 + 10×2000) / 20 = 1500');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
select is(public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'issue', 'branch_id', (select s01 from ids), 'reason', 'damaged', 'note', 'Хайрцаг нь хагарсан',
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'qty', 3)))) ->> 'lines', '1',
  '6. гэмтлээр зарлага гаргана');
select throws_ok($$ select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'issue', 'branch_id', (select s01 from ids), 'reason', 'lost',
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 6)))) $$,
  'P0003', 'Үлдэгдэл хүрэлцэхгүй', '7. үлдэгдлээс их зарлага гаргахгүй');
select throws_ok($$ select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'issue', 'branch_id', (select s01 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 1)))) $$,
  '22023', 'Шалтгаан буруу', '8. зарлагад шалтгаан заавал');
select throws_ok($$ select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s01 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select svc from vids), 'qty', 1)))) $$,
  '22023', 'Бараа буруу', '9. үйлчилгээнд үлдэгдэл хөтлөхгүй');
select throws_ok($$ select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s01 from ids), 'business_date', ((select today from ids) + 1)::text,
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 1)))) $$,
  '22023', 'Огноо буруу', '10. ирээдүйн огноогоор бичихгүй');
select throws_ok($$ select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s01 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 0)))) $$,
  '22023', 'Тоо буруу', '11. тэг тоо хүлээн авахгүй');

-- Өчигдрийн огноогоор S02-т орлого, өнөөдөр зарлага (өдрийн үлдэгдлийн тест)
select is(public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s02 from ids), 'business_date', ((select today from ids) - 1)::text,
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 4)))) ->> 'lines', '1',
  '12. өнгөрсөн огноогоор орлого нөхөж оруулна');
select is(public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'issue', 'branch_id', (select s02 from ids), 'reason', 'internal_use',
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 1)))) ->> 'lines', '1',
  '13. дотоод хэрэгцээний зарлага');

-- Эрх
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0003","role":"authenticated"}', true);
select throws_ok($$ select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s01 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 1)))) $$,
  '42501', null, '14. кассчин орлого авахгүй');
select throws_ok($$ insert into public.stock_documents (id, organization_id, branch_id, kind, business_date, line_count)
  values (gen_random_uuid(), (select org_a from ids), (select s01 from ids), 'receipt', current_date, 1) $$,
  '42501', null, '15. баримтыг шууд бичихгүй (зөвхөн RPC)');
select is((select count(*)::int from public.stock_documents), 3, '16. кассчин өөрийн салбарын (S01) 3 баримтыг харна');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0004","role":"authenticated"}', true);
select ok((public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s01 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 1)))) ->> 'id') is not null,
  '17. салбарын менежер өөрийн салбарт орлого авна (талх 6)');
select throws_ok($$ select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s02 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 1)))) $$,
  '42501', null, '18. менежер өөр салбарт орлого авахгүй');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0002","role":"authenticated"}', true);
select throws_ok($$ select public.post_stock_document((select org_b from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select s01 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 1)))) $$,
  '22023', 'Салбар олдсонгүй', '19. өөр байгууллагын салбарт бичихгүй');
select throws_ok($$ select public.post_stock_document((select org_b from ids), jsonb_build_object(
  'kind', 'receipt', 'branch_id', (select sb1 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select brd from vids), 'qty', 1)))) $$,
  '22023', 'Бараа буруу', '20. өөр байгууллагын бараа ашиглахгүй');
select is((select count(*)::int from public.stock_documents), 0, '21. Б байгууллага А-ийн баримтыг харахгүй');

-- ---------------------------------------------------------------------
-- Доод хэмжээ ба жагсаалт
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
select is(public.set_stock_min((select org_a from ids), jsonb_build_object(
  'variant_id', (select tea from vids), 'branch_id', (select s01 from ids), 'min_qty', 20)), 1, '22. доод хэмжээ тавина');
select is(public.set_stock_min((select org_a from ids), jsonb_build_object(
  'variant_id', (select tea from vids), 'all_branches', true, 'min_qty', 20)), 1,
  '23. бүх салбарт: зөвхөн өөрчлөгдөх салбар (S02) бичигдэнэ');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0003","role":"authenticated"}', true);
select throws_ok($$ select public.set_stock_min((select org_a from ids), jsonb_build_object(
  'variant_id', (select tea from vids), 'branch_id', (select s01 from ids), 'min_qty', 1)) $$,
  '42501', null, '24. кассчин доод хэмжээ өөрчлөхгүй');
select is((public.stock_list((select org_a from ids), jsonb_build_object('branch_id', (select s01 from ids))) -> 'items' -> 0 ->> 'product_name'),
  'Ногоон цай', '25. кассчин өөрийн салбарын үлдэгдлийг харна (өртөггүй)');
select ok(not (public.stock_list((select org_a from ids), jsonb_build_object('branch_id', (select s01 from ids))) -> 'items' -> 0 ? 'avg_cost'),
  '26. жагсаалтад өртөг байхгүй');
select throws_ok($$ select public.stock_list((select org_a from ids), jsonb_build_object('branch_id', (select s02 from ids))) $$,
  '42501', null, '27. кассчин өөр салбарын үлдэгдлийг харахгүй');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
insert into st select 'att', public.stock_list((select org_a from ids), jsonb_build_object('branch_id', (select s01 from ids), 'status', 'attention'));
select is((select jsonb_array_length(v -> 'items') from st where k = 'att'), 1, '28. анхааруулгад 1 бараа');
select is((select v -> 'items' -> 0 ->> 'status' from st where k = 'att'), 'low', '29. цай 17 ≤ 20 тул «дуусах дөхсөн»');
select is((public.stock_list((select org_a from ids), jsonb_build_object('branch_id', (select s02 from ids), 'q', 'tea-1')) -> 'items' -> 0 ->> 'status'),
  'nodata', '30. S02-т цайны хөдөлгөөн алга → «өгөгдөлгүй» (0 биш); SKU-гаар хайна');
select is((public.stock_list((select org_a from ids), jsonb_build_object('branch_id', (select s01 from ids), 'q', '8650000000101')) -> 'items' -> 0 ->> 'qty'),
  '17.000', '31. бар кодоор хайна');
select is((public.stock_list((select org_a from ids), jsonb_build_object('branch_id', (select s02 from ids), 'q', 'BRD-1',
            'as_of', ((select today from ids) - 1)::text)) -> 'items' -> 0 ->> 'qty'),
  '4.000', '32. өчигдрийн эцсийн үлдэгдэл = 4 (өнөөдрийн зарлага хасагдаагүй)');
select is((public.stock_list((select org_a from ids), jsonb_build_object('branch_id', (select s02 from ids), 'q', 'BRD-1',
            'as_of', ((select today from ids) - 2)::text)) -> 'items' -> 0 ->> 'status'),
  'nodata', '33. уржигдар хөдөлгөөн байгаагүй → өгөгдөлгүй');
select is((select (x ->> 'low')::int from jsonb_array_elements(public.stock_alerts((select org_a from ids))) x where x ->> 'code' = 'S01'),
  1, '34. салбарын анхааруулгын тоо');

-- ---------------------------------------------------------------------
-- Тооллого
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0003","role":"authenticated"}', true);
select throws_ok($$ select public.stocktake_start((select org_a from ids), jsonb_build_object('branch_id', (select s01 from ids))) $$,
  '42501', null, '35. кассчин тооллого эхлүүлэхгүй (stock.count байхгүй)');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0004","role":"authenticated"}', true);
insert into st select 'tk', to_jsonb(public.stocktake_start((select org_a from ids), jsonb_build_object('branch_id', (select s01 from ids))));
select throws_ok($$ select public.stocktake_start((select org_a from ids), jsonb_build_object('branch_id', (select s01 from ids))) $$,
  '23505', null, '36. нэг салбарт нэг л нээлттэй тооллого');
select is(public.stocktake_count((select org_a from ids), jsonb_build_object('stocktake_id', (select v #>> '{}' from st where k = 'tk'),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'counted_qty', 15),
                             jsonb_build_object('variant_id', (select brd from vids), 'counted_qty', 6)))), 2,
  '37. менежер 2 бараа тоолно');

-- Тоолсны дараа 2 ширхэг зарлага: батлахад алдагдахгүй (зөрүү нь тоолох агшны үлдэгдлээс)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'kind', 'issue', 'branch_id', (select s01 from ids), 'reason', 'expired',
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'qty', 2))));
select is((public.stocktake_lines_list((select org_a from ids), jsonb_build_object(
  'stocktake_id', (select v #>> '{}' from st where k = 'tk'))) ->> 'minus'), '1', '38. зөрүүтэй (дутуу) 1 бараа');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0003","role":"authenticated"}', true);
select throws_ok($$ select public.stocktake_count((select org_a from ids), jsonb_build_object('stocktake_id', (select v #>> '{}' from st where k = 'tk'),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'counted_qty', 1)))) $$,
  '42501', null, '39. кассчин тоолохгүй');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0004","role":"authenticated"}', true);
select is(public.stocktake_post((select org_a from ids), (select (v #>> '{}')::uuid from st where k = 'tk')) ->> 'changed', '1',
  '40. батлахад зөвхөн зөрүүтэй 1 мөр хөдөлгөөн болно');
select throws_ok($$ select public.stocktake_count((select org_a from ids), jsonb_build_object('stocktake_id', (select v #>> '{}' from st where k = 'tk'),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'counted_qty', 1)))) $$,
  '22023', 'Тооллого хаагдсан', '41. батлагдсан тооллогыг өөрчлөхгүй');
insert into st select 'hist', public.stock_variant((select org_a from ids), jsonb_build_object(
  'variant_id', (select tea from vids), 'branch_id', (select s01 from ids)));
select is((select v -> 'history' -> 0 ->> 'qty' || '/' || (v -> 'history' -> 0 ->> 'balance_after') from st where k = 'hist'),
  '-2.000/13.000', '42. түүх: тооллогоор −2, үлдэгдэл 17 − 2 − 2 = 13');
reset role;
select is((select sum(m.qty) from public.stock_movements m where m.branch_id = (select s01 from ids) and m.variant_id = (select tea from vids)),
  (select sb.qty from public.stock_balances sb where sb.branch_id = (select s01 from ids) and sb.variant_id = (select tea from vids)),
  '43. журналын нийлбэр = үлдэгдэл (тулгалт)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0002","role":"authenticated"}', true);
select throws_ok($$ select public.stock_variant((select org_b from ids), jsonb_build_object('variant_id', (select tea from vids))) $$,
  '22023', 'Бараа олдсонгүй', '44. өөр байгууллагын барааг харахгүй');

-- Жагсаалт, дэлгэрэнгүй
select is(jsonb_array_length(public.stock_documents_list((select org_a from ids)) -> 'items'), 0,
  '45. өөр байгууллагын баримтын жагсаалт хоосон');
reset role;
insert into st select 'doc', to_jsonb((select d.id from public.stock_documents d where d.organization_id = (select org_a from ids)
  and d.kind = 'receipt' order by d.created_at limit 1));
set local role authenticated;
select throws_ok($$ select public.stock_document_get((select org_a from ids), (select (v #>> '{}')::uuid from st where k = 'doc')) $$,
  '22023', 'Баримт олдсонгүй', '46. өөр байгууллагын баримтыг нээхгүй');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
select ok((select bool_and(x ->> 'kind' = 'receipt') and count(*) > 0
             from jsonb_array_elements(public.stock_documents_list((select org_a from ids), '{"kind":"receipt"}') -> 'items') x),
  '47. баримтын жагсаалт төрлөөр шүүнэ');
insert into st select 'dg', public.stock_document_get((select org_a from ids), (select (v #>> '{}')::uuid from st where k = 'doc'));
select ok((select (v ->> 'line_count')::int = jsonb_array_length(v -> 'lines')
             and (select bool_and((l ->> 'qty')::numeric > 0) from jsonb_array_elements(v -> 'lines') l)
             and not (v -> 'lines' -> 0 ? 'unit_cost') from st where k = 'dg'),
  '48. баримтын мөрүүд: тоо эерэг, өртөггүй');
select is(public.stocktakes_list((select org_a from ids)) -> 'items' -> 0 ->> 'status', 'posted',
  '49. тооллогын жагсаалт');
select is((select x ->> 'can_count' || '/' || (x ->> 'can_post') from (select public.stocktake_get((select org_a from ids),
  (select (v #>> '{}')::uuid from st where k = 'tk')) as x) s), 'true/true',
  '50. админ: тоолох, батлах эрхтэй');

select * from finish();
rollback;
