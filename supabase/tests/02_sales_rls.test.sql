-- docs/sql/tests/smoke_test.sql-ийн 17 шалгалтыг pgTAP болгосон (жинхэнэ Supabase Postgres 17 дээр).
begin;
select plan(20);
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000a2'),('00000000-0000-0000-0000-0000000000b1');
insert into public.organizations (id,slug,legal_name,display_name,status,is_vat_payer,settings)
values ('10000000-0000-0000-0000-000000000001','nomin-test','Номин тест ХХК','Номин тест','active',true,'{"ebarimt_enabled":true,"negative_stock":"block"}'),
       ('20000000-0000-0000-0000-000000000002','other-org','Өөр ХХК','Өөр','active',false,'{}');
insert into public.branches (id,organization_id,code,name,lat,lng) values
 ('11000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','S01','Төв',47.918,106.917),
 ('11000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','S02','Зайсан',47.88,106.91),
 ('21000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','S01','Өөр салбар',null,null);
insert into public.devices (id,organization_id,branch_id,code,name) values
 ('12000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001','K1','Касс 1');
insert into public.memberships (id,organization_id,user_id,status) values
 ('13000000-0000-0000-0000-0000000000a1','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','active'),
 ('13000000-0000-0000-0000-0000000000a2','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a2','active'),
 ('23000000-0000-0000-0000-0000000000b1','20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000b1','active');
insert into public.roles (id,organization_id,code,name) values
 ('14000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','cashier','Худалдагч'),
 ('14000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','owner','Удирдлага');
insert into public.role_permissions values ('14000000-0000-0000-0000-000000000001','sales.create',null),
 ('14000000-0000-0000-0000-000000000002','catalog.manage',null),('14000000-0000-0000-0000-000000000002','price.update',null);
-- a1 = худалдагч зөвхөн S01; a2 = удирдлага бүх байгууллага
insert into public.role_assignments (organization_id,membership_id,role_id,branch_id) values
 ('10000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-0000000000a1','14000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001');
insert into public.role_assignments (organization_id,membership_id,role_id) values
 ('10000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-0000000000a2','14000000-0000-0000-0000-000000000002');
insert into public.units (id,organization_id,code,name) values ('15000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','ш','ширхэг');
insert into public.products (id,organization_id,name,base_unit_id) values
 ('16000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Цамц хөвөн','15000000-0000-0000-0000-000000000001');
insert into public.product_variants (id,organization_id,product_id,sku,is_default) values
 ('17000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','16000000-0000-0000-0000-000000000001','TS-001',true);
insert into public.variant_prices (organization_id,variant_id,price,valid) values
 ('10000000-0000-0000-0000-000000000001','17000000-0000-0000-0000-000000000001',25000,tstzrange(now()-interval '1 day',null));
insert into public.stock_balances (organization_id,branch_id,variant_id,qty,avg_cost) values
 ('10000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001','17000000-0000-0000-0000-000000000001',5,14000);


-- 1
select throws_ok($$ insert into public.devices (organization_id,branch_id,code,name) values
  ('10000000-0000-0000-0000-000000000001','21000000-0000-0000-0000-000000000001','K9','x') $$, '23503', null, '1. өөр байгууллагын салбарт төхөөрөмж (нийлмэл FK)');
-- 2
select throws_ok($$ insert into public.variant_prices (organization_id,variant_id,price) values
  ('10000000-0000-0000-0000-000000000001','17000000-0000-0000-0000-000000000001',26000) $$, '23P01', null, '2. үнийн хугацаа давхцахгүй');
-- 3
select ok((select search_text like '%'||app.search_norm('tsamts')||'%' from public.products), '3. «tsamts» хайлт «Цамц»-ыг олно');
select is(app.search_norm('Хүнс'), app.search_norm('khuns'), '3б. «Хүнс» = «khuns»');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

select results_eq('select code from public.branches order by code', $$values ('S01')$$, '4. худалдагч зөвхөн өөрийн салбарыг харна');
select ok(public.record_sale('{"id":"018f0000-0000-7000-8000-000000000001","organization_id":"10000000-0000-0000-0000-000000000001",
 "branch_id":"11000000-0000-0000-0000-000000000001","device_id":"12000000-0000-0000-0000-000000000001","receipt_no":"S01-K1-000001",
 "items":[{"variant_id":"17000000-0000-0000-0000-000000000001","qty":2,"unit_price":25000,"discount_amount":1000}],
 "payments":[{"method":"cash","amount":49000,"tendered":50000}]}'::jsonb) is not null, '5. борлуулалт бүртгэгдэнэ');
select lives_ok($$ select public.record_sale('{"id":"018f0000-0000-7000-8000-000000000001","organization_id":"10000000-0000-0000-0000-000000000001","branch_id":"11000000-0000-0000-0000-000000000001","items":[],"payments":[]}'::jsonb) $$,
  '6. ижил ID дахин ирэхэд алдаагүй (идемпотент)');
select throws_ok($$ select public.record_sale('{"id":"018f0000-0000-7000-8000-000000000002","organization_id":"10000000-0000-0000-0000-000000000001","branch_id":"11000000-0000-0000-0000-000000000001","items":[{"variant_id":"17000000-0000-0000-0000-000000000001","qty":10,"unit_price":25000}],"payments":[{"method":"cash","amount":250000}]}'::jsonb) $$,
  'P0003', null, '7. үлдэгдэл хүрэлцэхгүй бол хориглоно');
select throws_ok($$ select public.record_sale('{"id":"018f0000-0000-7000-8000-000000000003","organization_id":"10000000-0000-0000-0000-000000000001","branch_id":"11000000-0000-0000-0000-000000000002","items":[],"payments":[]}'::jsonb) $$,
  '42501', null, '8. эрхгүй салбарт борлуулалт хийхгүй');
select throws_ok($$ insert into public.sales (id,organization_id,branch_id,source,sold_at,business_date,subtotal,total)
  values (gen_random_uuid(),'10000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001','manual',now(),current_date,1,1) $$,
  '42501', null, '9. sales-д шууд insert хийхгүй');
select throws_ok('select unit_cost from public.sale_items', '42501', null, '10. өртгийн багана нуугдсан');
select is((select count(*)::int from public.sales), 1, '10б. нэг л борлуулалт (давхардаагүй)');
select is((select qty from public.stock_balances), 3.000, '10в. үлдэгдэл 5 − 2 = 3');
select throws_ok($$ update public.products set name='Хакердсан' where true $$, '42501', null, '11. худалдагч бараа засахгүй');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);

select is((select count(*)::int from public.sales) + (select count(*)::int from public.products) + (select count(*)::int from public.branches),
  0, '12. өөр байгууллагын хэрэглэгч юу ч харахгүй');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);

select is((select count(*)::int from public.branches), 2, '13. удирдлага 2 салбарыг харна');
update public.products set name='Цамц хөвөн (шинэ)';
reset role;
select is((select after->>'name' from public.audit_log where entity_type='products' and action='UPDATE'), 'Цамц хөвөн (шинэ)', '13б. аудит бичигдсэн');

insert into public.integration_sources (id,organization_id,kind,name) values
 ('18000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','api_push','Хуучин POS');
set local role service_role;
select public.ingest_sale('18000000-0000-0000-0000-000000000001','{"id":"018f0000-0000-7000-8000-0000000000e1","organization_id":"10000000-0000-0000-0000-000000000001","branch_id":"11000000-0000-0000-0000-000000000001","external_id":"OLD-778","items":[{"variant_id":"17000000-0000-0000-0000-000000000001","qty":1,"unit_price":25000}],"payments":[{"method":"card","amount":25000}]}'::jsonb);
select public.ingest_sale('18000000-0000-0000-0000-000000000001','{"id":"018f0000-0000-7000-8000-0000000000e2","organization_id":"10000000-0000-0000-0000-000000000001","branch_id":"11000000-0000-0000-0000-000000000001","external_id":"OLD-778","items":[{"variant_id":"17000000-0000-0000-0000-000000000001","qty":1,"unit_price":25000}],"payments":[{"method":"card","amount":25000}]}'::jsonb);
reset role;
select is((select count(*)::int from public.sales where external_id = 'OLD-778'), 1, '15. гадны POS-ын баримт давхардахгүй');

set local role authenticated;
select throws_ok($$ select public.ingest_sale('18000000-0000-0000-0000-000000000001','{}'::jsonb) $$, '42501', null, '16. хэрэглэгч ingest_sale дуудахгүй');
reset role;
select throws_ok($$ insert into public.organizations (slug,legal_name,display_name) values ('admin','Тест ХХК','Тест') $$, '23514', null, '17. хадгалагдсан URL нэр');

select * from finish();
rollback;
