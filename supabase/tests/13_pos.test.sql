-- 1.8 Хөнгөн POS: ээлж, бар код, борлуулалт, хөнгөлөлт/буцаалтын хязгаар, баримт, Z-тайлан.
begin;
select plan(17);
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000d0a01'),('00000000-0000-0000-0000-0000000d0b01');
insert into public.organizations (id,slug,legal_name,display_name,status,is_vat_payer,settings)
values ('d0000000-0000-0000-0000-000000000001','pos-test','POS тест ХХК','POS тест','active',true,'{}'),
       ('d0000000-0000-0000-0000-000000000002','pos-other','Өөр ХХК','Өөр','active',false,'{}');
insert into public.branches (id,organization_id,code,name) values
 ('d1000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','S01','Төв');
insert into public.devices (id,organization_id,branch_id,code,name) values
 ('d2000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001','K1','Касс 1');
insert into public.memberships (id,organization_id,user_id,status,display_name) values
 ('d3000000-0000-0000-0000-000000000a01','d0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000d0a01','active','Сараа'),
 ('d3000000-0000-0000-0000-000000000b01','d0000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000d0b01','active','Бат');
insert into public.roles (id,organization_id,code,name) values
 ('d4000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','cashier','Худалдагч');
insert into public.role_permissions values
 ('d4000000-0000-0000-0000-000000000001','sales.create',null),
 ('d4000000-0000-0000-0000-000000000001','sales.refund','{"max_amount":50000}'),
 ('d4000000-0000-0000-0000-000000000001','sales.discount','{"max_pct":5}'),
 ('d4000000-0000-0000-0000-000000000001','shift.manage',null);
insert into public.role_assignments (organization_id,membership_id,role_id,branch_id) values
 ('d0000000-0000-0000-0000-000000000001','d3000000-0000-0000-0000-000000000a01','d4000000-0000-0000-0000-000000000001','d1000000-0000-0000-0000-000000000001');
insert into public.units (id,organization_id,code,name) values ('d5000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','ш','ширхэг');
insert into public.products (id,organization_id,name,base_unit_id) values
 ('d6000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','Цай 100г','d5000000-0000-0000-0000-000000000001');
insert into public.product_variants (id,organization_id,product_id,sku,is_default) values
 ('d7000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','d6000000-0000-0000-0000-000000000001','TEA-100',true);
insert into public.barcodes (organization_id,variant_id,barcode) values
 ('d0000000-0000-0000-0000-000000000001','d7000000-0000-0000-0000-000000000001','8650000000123');
insert into public.variant_prices (organization_id,variant_id,price,valid) values
 ('d0000000-0000-0000-0000-000000000001','d7000000-0000-0000-0000-000000000001',10000,tstzrange(now()-interval '1 day',null));
create temp table sh (id uuid);
grant all on sh to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0a01","role":"authenticated"}', true);
-- 1, 2
select is((public.pos_lookup('d1000000-0000-0000-0000-000000000001', '8650000000123') ->> 'price')::numeric, 10000::numeric,
  '1. бар кодоор бараа, салбарын үнэ');
select is(public.pos_lookup('d1000000-0000-0000-0000-000000000001', 'NOPE'), null, '2. олдохгүй бол null');
-- 3
select throws_ok($$ select public.pos_checkout('{"id":"018f0000-0000-7000-8000-0000000d0001","shift_id":"018f0000-0000-7000-8000-0000000d0fff","items":[],"payments":[]}') $$,
  'P0001', null, '3. нээлттэй ээлжгүй бол борлуулалт хийхгүй');
-- 4, 5
insert into sh select (public.pos_open_shift('d2000000-0000-0000-0000-000000000001', 50000) ->> 'id')::uuid;
select ok((select id from sh) is not null, '4. ээлж нээгдэнэ');
select ok((public.pos_open_shift('d2000000-0000-0000-0000-000000000001', 0) ->> 'resumed')::boolean, '5. өөрийн нээлттэй ээлжийг үргэлжлүүлнэ');
-- 6
select is(public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0001','shift_id',(select id from sh),
  'items', '[{"variant_id":"d7000000-0000-0000-0000-000000000001","qty":"2","unit_price":"10000"}]'::jsonb,
  'payments', '[{"method":"cash","amount":20000,"tendered":20000}]'::jsonb)) ->> 'receipt_no', 'S01-K1-000001',
  '6. борлуулалт, кассын дараалсан дугаар');
-- 7
select is(public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0001','shift_id',(select id from sh),
  'items','[]'::jsonb,'payments','[]'::jsonb)) ->> 'receipt_no', 'S01-K1-000001', '7. дахин дарахад өмнөх баримт, шинэ дугааргүй');
-- 8
select throws_ok(format($$ select public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0002','shift_id',%L::uuid,
  'items','[{"variant_id":"d7000000-0000-0000-0000-000000000001","qty":"1","unit_price":"10000","discount_amount":"1000"}]'::jsonb,
  'payments','[{"method":"card","amount":9000}]'::jsonb)) $$, (select id from sh)),
  'P0001', null, '8. 10% хөнгөлөлт 5%-ийн хязгаараас их');
-- 9
select lives_ok(format($$ select public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0003','shift_id',%L::uuid,
  'items','[{"variant_id":"d7000000-0000-0000-0000-000000000001","qty":"1","unit_price":"10000","discount_amount":"500"}]'::jsonb,
  'payments','[{"method":"card","amount":9500}]'::jsonb)) $$, (select id from sh)), '9. 5% хөнгөлөлт зөвшөөрөгдөнө');
-- 10
select lives_ok(format($$ select public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0004','shift_id',%L::uuid,
  'kind','return','original_sale_id','018f0000-0000-7000-8000-0000000d0001',
  'items','[{"variant_id":"d7000000-0000-0000-0000-000000000001","qty":"1","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":10000}]'::jsonb)) $$, (select id from sh)), '10. нэг ширхэг буцаана');
-- 11
select throws_ok(format($$ select public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0005','shift_id',%L::uuid,
  'kind','return','original_sale_id','018f0000-0000-7000-8000-0000000d0001',
  'items','[{"variant_id":"d7000000-0000-0000-0000-000000000001","qty":"2","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":20000}]'::jsonb)) $$, (select id from sh)),
  'P0001', null, '11. үлдсэн дүнгээс их буцаалт хийхгүй');
-- 12
select lives_ok(format($$ select public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0006','shift_id',%L::uuid,
  'items','[{"variant_id":"d7000000-0000-0000-0000-000000000001","qty":"6","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":60000}]'::jsonb)) $$, (select id from sh)), '12. 60,000₮ борлуулалт');
select throws_ok(format($$ select public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0007','shift_id',%L::uuid,
  'kind','return','original_sale_id','018f0000-0000-7000-8000-0000000d0006',
  'items','[{"variant_id":"d7000000-0000-0000-0000-000000000001","qty":"6","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":60000}]'::jsonb)) $$, (select id from sh)),
  'P0001', null, '13. худалдагчийн буцаалтын хязгаар 50,000₮');
-- 14
select is((select (i ->> 'returned_qty')::numeric
             from jsonb_array_elements(public.pos_receipt('d0000000-0000-0000-0000-000000000001', '{"receipt_no":"s01-k1-000001"}') -> 'items') i),
  1::numeric, '14. баримтаас өмнө буцаасан тоо харагдана');
-- 15
select is((public.pos_close_shift((select id from sh), 120000) ->> 'expected_cash')::numeric, 120000::numeric,
  '15. хүлээгдэх бэлэн: 50,000 + 20,000 + 60,000 − 10,000');
-- 16
select throws_ok(format($$ select public.pos_checkout(jsonb_build_object('id','018f0000-0000-7000-8000-0000000d0008','shift_id',%L::uuid,
  'items','[{"variant_id":"d7000000-0000-0000-0000-000000000001","qty":"1","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":10000}]'::jsonb)) $$, (select id from sh)),
  'P0001', null, '16. хаагдсан ээлжинд борлуулалт хийхгүй');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0b01","role":"authenticated"}', true);
-- 17
select is(public.pos_receipt('d0000000-0000-0000-0000-000000000001', '{"receipt_no":"S01-K1-000001"}'), null,
  '17. өөр байгууллагын хэрэглэгч баримт харахгүй');
reset role;
select * from finish();
rollback;
