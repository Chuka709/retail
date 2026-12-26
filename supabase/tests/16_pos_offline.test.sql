-- 2-р шат: офлайн касс — каталог татах, офлайн борлуулалт синк (идемпотент, үлдэгдлээр хориглохгүй), зөрүүний тайлан.
begin;
select plan(10);
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000e0a01'),('00000000-0000-0000-0000-0000000e0b01');
insert into public.organizations (id,slug,legal_name,display_name,status,is_vat_payer,settings)
values ('e0000000-0000-0000-0000-000000000001','pos-off','POS тест ХХК','POS тест','active',true,'{"negative_stock":"block"}'),
       ('e0000000-0000-0000-0000-000000000002','pos-off2','Өөр ХХК','Өөр','active',false,'{}');
insert into public.branches (id,organization_id,code,name) values
 ('e1000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','S01','Төв');
insert into public.devices (id,organization_id,branch_id,code,name) values
 ('e2000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','K1','Касс 1');
insert into public.memberships (id,organization_id,user_id,status,display_name) values
 ('e3000000-0000-0000-0000-000000000a01','e0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000e0a01','active','Сараа'),
 ('e3000000-0000-0000-0000-000000000b01','e0000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000e0b01','active','Бат');
insert into public.roles (id,organization_id,code,name) values
 ('e4000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','cashier','Худалдагч');
insert into public.role_permissions values
 ('e4000000-0000-0000-0000-000000000001','sales.create',null),
 ('e4000000-0000-0000-0000-000000000001','sales.refund','{"max_amount":50000}'),
 ('e4000000-0000-0000-0000-000000000001','sales.discount','{"max_pct":5}'),
 ('e4000000-0000-0000-0000-000000000001','shift.manage',null);
insert into public.role_assignments (organization_id,membership_id,role_id,branch_id) values
 ('e0000000-0000-0000-0000-000000000001','e3000000-0000-0000-0000-000000000a01','e4000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001');
insert into public.units (id,organization_id,code,name) values ('e5000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','ш','ширхэг');
insert into public.products (id,organization_id,name,base_unit_id) values
 ('e6000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','Цай 100г','e5000000-0000-0000-0000-000000000001');
insert into public.product_variants (id,organization_id,product_id,sku,is_default) values
 ('e7000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001','e6000000-0000-0000-0000-000000000001','TEA-100',true);
insert into public.barcodes (organization_id,variant_id,barcode) values
 ('e0000000-0000-0000-0000-000000000001','e7000000-0000-0000-0000-000000000001','8650000000123');
insert into public.variant_prices (organization_id,variant_id,price,valid) values
 ('e0000000-0000-0000-0000-000000000001','e7000000-0000-0000-0000-000000000001',10000,tstzrange(now()-interval '1 day',null));
insert into public.stock_balances (organization_id,branch_id,variant_id,qty) values
 ('e0000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000001','e7000000-0000-0000-0000-000000000001',5);
create temp table sh (id uuid);
grant all on sh to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0a01","role":"authenticated"}', true);
-- 1
select is((select (i ->> 'price')::numeric from jsonb_array_elements(public.pos_catalog('e1000000-0000-0000-0000-000000000001') -> 'items') i
            where i -> 'barcodes' @> '[{"code":"8650000000123"}]'), 10000::numeric, '1. каталог: бар код, үнэтэй бараа');
insert into sh select (public.pos_open_shift('e2000000-0000-0000-0000-000000000001', 0) ->> 'id')::uuid;
-- 2 (block тохиргоотой ч офлайн борлуулалт орно, сөрөг үлдэгдэл буцна)
select is((public.pos_sync_sale(jsonb_build_object('id','018f0000-0000-7000-8000-0000000e0001','shift_id',(select id from sh),
  'receipt_no','s01-k1-x1abc','sold_at',now() - interval '1 minute',
  'items','[{"variant_id":"e7000000-0000-0000-0000-000000000001","qty":"7","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":70000}]'::jsonb)) -> 'negative' -> 0 ->> 'qty')::numeric, -2::numeric,
  '2. офлайн борлуулалт үлдэгдлээр хориглогдохгүй, сөрөг үлдэгдэл (−2) хариунд');
-- 3
select ok((select offline_synced_at is not null and receipt_no = 'S01-K1-X1ABC' from public.sales
            where id = '018f0000-0000-7000-8000-0000000e0001'), '3. офлайн гэж тэмдэглэгдэж, кассын дугаар хадгалагдана');
-- 4
select ok((public.pos_sync_sale(jsonb_build_object('id','018f0000-0000-7000-8000-0000000e0001','shift_id',(select id from sh),
  'receipt_no','S01-K1-X1ABC','sold_at',now(),'items','[]'::jsonb,'payments','[]'::jsonb)) ->> 'duplicate')::boolean,
  '4. дахин синк хийхэд давхардахгүй');
-- 5
select throws_ok($$ select public.record_sale(jsonb_build_object('id','018f0000-0000-7000-8000-0000000e0002',
  'organization_id','e0000000-0000-0000-0000-000000000001','branch_id','e1000000-0000-0000-0000-000000000001',
  'offline',true,'items','[{"variant_id":"e7000000-0000-0000-0000-000000000001","qty":"1","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":10000}]'::jsonb)) $$,
  'P0003', null, '5. онлайн касс offline туг тавьж үлдэгдлийн хориглолтыг тойрохгүй');
-- 6
select throws_ok(format($$ select public.pos_sync_sale(jsonb_build_object('id','018f0000-0000-7000-8000-0000000e0003',
  'shift_id',%L::uuid,'receipt_no','bad no!','sold_at',now(),
  'items','[{"variant_id":"e7000000-0000-0000-0000-000000000001","qty":"1","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":10000}]'::jsonb)) $$, (select id from sh)), '22023', null, '6. буруу баримтын дугаар');
-- 7
select throws_ok(format($$ select public.pos_sync_sale(jsonb_build_object('id','018f0000-0000-7000-8000-0000000e0004',
  'shift_id',%L::uuid,'receipt_no','S01-K1-X2','sold_at',now() + interval '1 hour',
  'items','[{"variant_id":"e7000000-0000-0000-0000-000000000001","qty":"1","unit_price":"10000"}]'::jsonb,
  'payments','[{"method":"cash","amount":10000}]'::jsonb)) $$, (select id from sh)), '22023', null, '7. ирээдүйн цагтай борлуулалт');
-- 8, 9
select is((public.pos_offline_report('e0000000-0000-0000-0000-000000000001') -> 'sales' -> 0 ->> 'count')::int, 1,
  '8. тайлан: офлайн борлуулалтын тоо');
select is((public.pos_offline_report('e0000000-0000-0000-0000-000000000001') -> 'negative' -> 0 ->> 'qty')::numeric, -2::numeric,
  '9. тайлан: сөрөг үлдэгдэлтэй бараа');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000e0b01","role":"authenticated"}', true);
-- 10
select throws_ok($$ select public.pos_catalog('e1000000-0000-0000-0000-000000000001') $$, '42501', null,
  '10. өөр байгууллагын хэрэглэгч каталог татахгүй');
reset role;
select * from finish();
rollback;
