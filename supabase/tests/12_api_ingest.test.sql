-- 1.9: API түлхүүр, гадны POS-ын борлуулалт (/api/v1/sales → api_ingest_sale), буцаалтын хязгаар, НӨАТ-ын тохиргоо.
begin;
select plan(20);
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000c0a01'),('00000000-0000-0000-0000-0000000c0a02');
insert into public.organizations (id,slug,legal_name,display_name,status,is_vat_payer,settings)
values ('c0000000-0000-0000-0000-000000000001','api-test','API тест ХХК','API тест','active',true,'{}');
insert into public.branches (id,organization_id,code,name) values
 ('c1000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','S01','Төв'),
 ('c1000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001','S02','Зайсан');
insert into public.memberships (id,organization_id,user_id,status) values
 ('c3000000-0000-0000-0000-000000000a01','c0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000c0a01','active'),
 ('c3000000-0000-0000-0000-000000000a02','c0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000c0a02','active');
insert into public.roles (id,organization_id,code,name) values
 ('c4000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','integr','Интеграци'),
 ('c4000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-000000000001','cashier','Худалдагч');
insert into public.role_permissions values ('c4000000-0000-0000-0000-000000000001','integrations.manage',null),
 ('c4000000-0000-0000-0000-000000000002','sales.create',null),('c4000000-0000-0000-0000-000000000002','sales.refund',null);
insert into public.role_assignments (organization_id,membership_id,role_id) values
 ('c0000000-0000-0000-0000-000000000001','c3000000-0000-0000-0000-000000000a01','c4000000-0000-0000-0000-000000000001'),
 ('c0000000-0000-0000-0000-000000000001','c3000000-0000-0000-0000-000000000a02','c4000000-0000-0000-0000-000000000002');
insert into public.units (id,organization_id,code,name) values ('c5000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','ш','ширхэг');
insert into public.products (id,organization_id,name,base_unit_id) values
 ('c6000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','Ус 0.5л','c5000000-0000-0000-0000-000000000001');
insert into public.product_variants (id,organization_id,product_id,sku,is_default) values
 ('c7000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000001','c6000000-0000-0000-0000-000000000001','W-05',true);
insert into public.barcodes (organization_id,variant_id,barcode) values
 ('c0000000-0000-0000-0000-000000000001','c7000000-0000-0000-0000-000000000001','8650000000017');
create temp table k (n int, id uuid, key text);
grant all on k to authenticated, service_role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0a02","role":"authenticated"}', true);
-- 1
select throws_ok($$ select public.create_api_key('c0000000-0000-0000-0000-000000000001', '{"name":"Касс"}') $$,
  '42501', null, '1. integrations.manage эрхгүй бол түлхүүр үүсгэхгүй');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0a01","role":"authenticated"}', true);
insert into k select 1, (r ->> 'id')::uuid, r ->> 'key'
  from public.create_api_key('c0000000-0000-0000-0000-000000000001', '{"name":"Гадны POS"}') r;
insert into k select 2, (r ->> 'id')::uuid, r ->> 'key'
  from public.create_api_key('c0000000-0000-0000-0000-000000000001',
                             '{"name":"Зөвхөн S01","branch_id":"c1000000-0000-0000-0000-000000000001"}') r;
-- 2
select ok((select key ~ '^rtl_[0-9a-f]{48}$' from k where n = 1), '2. түлхүүр rtl_ + 48 hex');
-- 3
select throws_ok('select key_hash from public.api_keys', '42501', null, '3. hash багана хэзээ ч уншигдахгүй');
-- 4
select is((select count(*)::int from public.api_keys), 2, '4. эрхтэй хэрэглэгч түлхүүрийн жагсаалтыг харна');
-- 5
select throws_ok($$ select public.api_ingest_sale('x', '{}') $$, '42501', null, '5. хэрэглэгч api_ingest_sale дуудахгүй');

reset role;
set local role service_role;
-- 6
select is((public.api_ingest_sale(encode(extensions.digest((select key from k where n = 1), 'sha256'), 'hex'),
  '{"external_id":"EXT-1","branch_code":"s01","items":[{"barcode":"8650000000017","qty":"3","unit_price":"1500"}]}') ->> 'total')::numeric,
  4500::numeric, '6. бар кодоор, салбарын кодоор борлуулалт орно (төлбөргүй бол нэг «бусад»)');
-- 7
select ok((public.api_ingest_sale(encode(extensions.digest((select key from k where n = 1), 'sha256'), 'hex'),
  '{"external_id":"EXT-1","branch_code":"S01","items":[{"sku":"W-05","qty":"3","unit_price":"1500"}]}') ->> 'duplicate')::boolean,
  '7. ижил external_id дахин ирвэл давхардахгүй');
-- 8
select throws_ok($$ select public.api_ingest_sale('deadbeef', '{"external_id":"X","branch_code":"S01","items":[]}') $$,
  '28000', null, '8. буруу түлхүүр');
-- 9
select throws_ok(format($$ select public.api_ingest_sale(%L,
  '{"external_id":"EXT-2","branch_code":"S02","items":[{"sku":"W-05","qty":"1","unit_price":"1500"}]}') $$,
  encode(extensions.digest((select key from k where n = 2), 'sha256'), 'hex')),
  '42501', null, '9. салбарт хязгаарласан түлхүүр өөр салбарт бичихгүй');
-- 10
select throws_ok(format($$ select public.api_ingest_sale(%L,
  '{"external_id":"EXT-3","branch_code":"S01","items":[{"sku":"NOPE","qty":"1","unit_price":"1500"}]}') $$,
  encode(extensions.digest((select key from k where n = 1), 'sha256'), 'hex')),
  'P0002', null, '10. үл мэдэх SKU');
-- 11
select lives_ok(format($$ select public.api_ingest_sale(%L,
  '{"external_id":"RET-1","kind":"return","original_external_id":"EXT-1","branch_code":"S01","items":[{"sku":"W-05","qty":"2","unit_price":"1500"}]}') $$,
  encode(extensions.digest((select key from k where n = 1), 'sha256'), 'hex')),
  '11. эх баримтаас 2 ширхэг буцаана');
-- 12
select throws_ok(format($$ select public.api_ingest_sale(%L,
  '{"external_id":"RET-2","kind":"return","original_external_id":"EXT-1","branch_code":"S01","items":[{"sku":"W-05","qty":"2","unit_price":"1500"}]}') $$,
  encode(extensions.digest((select key from k where n = 1), 'sha256'), 'hex')),
  'P0001', 'Буцаалт эх баримтын тооноос их байна', '12. нийт буцаалт (2+2) зарснаас (3) их байж болохгүй');
-- 13
select is((select count(*)::int from public.sales where organization_id = 'c0000000-0000-0000-0000-000000000001'), 2,
  '13. нэг борлуулалт, нэг буцаалт');
-- 14
select is((select vat_total from public.sales where external_id = 'EXT-1'), 409.09::numeric(14,2),
  '14. НӨАТ анхдагч 10%: 4500 × 10/110');
reset role;

-- 15
update public.organizations set settings = '{"vat_rate":0.9}' where id = 'c0000000-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok(format($$ select public.api_ingest_sale(%L,
  '{"external_id":"EXT-4","branch_code":"S01","items":[{"sku":"W-05","qty":"1","unit_price":"1500"}]}') $$,
  encode(extensions.digest((select key from k where n = 1), 'sha256'), 'hex')),
  'P0001', null, '15. буруу НӨАТ-ын хувьтай бол борлуулалт хийхгүй');
reset role;

-- 16
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0a01","role":"authenticated"}', true);
select lives_ok($$ select public.revoke_api_key((select id from k where n = 1)) $$, '16. түлхүүрийг хүчингүй болгоно');
reset role;
set local role service_role;
-- 17
select throws_ok(format($$ select public.api_ingest_sale(%L,
  '{"external_id":"EXT-5","branch_code":"S01","items":[{"sku":"W-05","qty":"1","unit_price":"1500"}]}') $$,
  encode(extensions.digest((select key from k where n = 1), 'sha256'), 'hex')),
  '28000', null, '17. хүчингүй түлхүүр ажиллахгүй');
reset role;


-- 18–20: хүсэлтийн хязгаар
update public.organizations set settings = '{"api_rate_per_minute":1}' where id = 'c0000000-0000-0000-0000-000000000001';
set local role service_role;
select lives_ok(format($$ select public.api_ingest_sale(%L,
  '{"external_id":"RL-1","branch_code":"S01","items":[{"sku":"W-05","qty":"1","unit_price":"1500"}]}') $$,
  encode(extensions.digest((select key from k where n = 2), 'sha256'), 'hex')), '18. минутын эхний хүсэлт орно');
select throws_ok(format($$ select public.api_ingest_sale(%L,
  '{"external_id":"RL-2","branch_code":"S01","items":[{"sku":"W-05","qty":"1","unit_price":"1500"}]}') $$,
  encode(extensions.digest((select key from k where n = 2), 'sha256'), 'hex')),
  'P0001', 'Хүсэлт хэт олон (минутад 1)', '19. хязгаар давсан хүсэлт татгалзана');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0a01","role":"authenticated"}', true);
select throws_ok('select * from public.api_rate_counters', '42501', null, '20. тоолуур хэрэглэгчид харагдахгүй');
reset role;

select * from finish();
rollback;
