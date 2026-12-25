-- 1.9: борлуулалтын тохиргоо (update_org_sales_settings), самбарын хувилбар (dashboard_version).
begin;
select plan(8);
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000f1a01'),('00000000-0000-0000-0000-0000000f1a02');
insert into public.organizations (id,slug,legal_name,display_name,status,settings)
values ('f1000000-0000-0000-0000-000000000001','set-test','Тохиргоо ХХК','Тохиргоо','active','{"ebarimt_enabled":false}');
insert into public.branches (id,organization_id,code,name) values
 ('f1100000-0000-0000-0000-000000000001','f1000000-0000-0000-0000-000000000001','S01','Төв');
insert into public.memberships (id,organization_id,user_id,status) values
 ('f1300000-0000-0000-0000-000000000a01','f1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000f1a01','active'),
 ('f1300000-0000-0000-0000-000000000a02','f1000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000f1a02','active');
insert into public.roles (id,organization_id,code,name) values
 ('f1400000-0000-0000-0000-000000000001','f1000000-0000-0000-0000-000000000001','adm','Админ'),
 ('f1400000-0000-0000-0000-000000000002','f1000000-0000-0000-0000-000000000001','view','Харагч');
insert into public.role_permissions values ('f1400000-0000-0000-0000-000000000001','settings.manage',null),
 ('f1400000-0000-0000-0000-000000000001','dashboard.view',null),('f1400000-0000-0000-0000-000000000002','dashboard.view',null);
insert into public.role_assignments (organization_id,membership_id,role_id) values
 ('f1000000-0000-0000-0000-000000000001','f1300000-0000-0000-0000-000000000a01','f1400000-0000-0000-0000-000000000001'),
 ('f1000000-0000-0000-0000-000000000001','f1300000-0000-0000-0000-000000000a02','f1400000-0000-0000-0000-000000000002');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f1a02","role":"authenticated"}', true);
select throws_ok($$ select public.update_org_sales_settings('f1000000-0000-0000-0000-000000000001', '{"vat_rate":0.1}') $$,
  '42501', null, '1. settings.manage эрхгүй бол засахгүй');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f1a01","role":"authenticated"}', true);
select is((public.update_org_sales_settings('f1000000-0000-0000-0000-000000000001',
  '{"is_vat_payer":true,"vat_rate":0.1,"city_tax_rate":0.02,"negative_stock":"block","api_rate_per_minute":120}')
  -> 'settings' ->> 'city_tax_rate')::numeric, 0.02::numeric, '2. тохиргоо хадгалагдана');
select throws_ok($$ select public.update_org_sales_settings('f1000000-0000-0000-0000-000000000001', '{"vat_rate":0.9}') $$,
  '22023', null, '3. буруу НӨАТ-ын хувь');
select throws_ok($$ select public.update_org_sales_settings('f1000000-0000-0000-0000-000000000001', '{"negative_stock":"x"}') $$,
  '22023', null, '4. буруу сөрөг үлдэгдлийн утга');
reset role;
select ok((select is_vat_payer and settings ->> 'ebarimt_enabled' = 'false' and settings ->> 'negative_stock' = 'block'
             from public.organizations where id = 'f1000000-0000-0000-0000-000000000001'),
  '5. бусад тохиргоо (ebarimt_enabled) хэвээр, шинэ нь нэмэгдсэн');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f1a02","role":"authenticated"}', true);
create temp table v (s text);
insert into v select public.dashboard_version('f1000000-0000-0000-0000-000000000001');
select is((select s from v), ':0', '6. борлуулалтгүй үед хоосон хувилбар');
reset role;
insert into public.daily_branch_sales (organization_id, branch_id, business_date, net, receipts)
values ('f1000000-0000-0000-0000-000000000001','f1100000-0000-0000-0000-000000000001',
        (now() at time zone 'Asia/Ulaanbaatar')::date, 1000, 1);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f1a02","role":"authenticated"}', true);
select isnt(public.dashboard_version('f1000000-0000-0000-0000-000000000001'), (select s from v),
  '7. шинэ борлуулалтын дараа хувилбар өөрчлөгдөнө');
reset role;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000f1b01');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000f1b01","role":"authenticated"}', true);
select is(public.dashboard_version('f1000000-0000-0000-0000-000000000001'), ':0', '8. гишүүн биш хүн юу ч харахгүй (RLS)');
reset role;
select * from finish();
rollback;
