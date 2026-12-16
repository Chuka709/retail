-- 1.7 Дашбоард: нэгтгэлийг бүрэн тооцох (өртөг, бараа, цаг, сар), дараалал хоослох, dashboard RPC,
-- эрх (салбар, санхүү), тенант, өгөгдөлгүйг 0-оос ялгах.
begin;
select plan(45);

-- d1 = А-ийн эзэмшигч (admin + executive), d2 = Б-ийн эзэмшигч, d3 = А-ийн кассчин (S01), d4 = А-ийн менежер (S01)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000d0001', 'owner-a@dash.mn'),
  ('00000000-0000-0000-0000-0000000d0002', 'owner-b@dash.mn'),
  ('00000000-0000-0000-0000-0000000d0003', 'cash-a@staff.invalid'),
  ('00000000-0000-0000-0000-0000000d0004', 'mgr-a@staff.invalid');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Самбар Маркет","slug":"dash-a"}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0002","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Өөр Самбар","slug":"dash-b"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug in ('dash-a', 'dash-b');

create temp table ids as
select (select id from public.organizations where slug = 'dash-a') as org_a,
       (select id from public.organizations where slug = 'dash-b') as org_b,
       '0d000000-0000-0000-0000-0000000000d1'::uuid as s01,
       '0d000000-0000-0000-0000-0000000000d2'::uuid as s02,
       '0d000000-0000-0000-0000-0000000000d9'::uuid as sb1,
       (select (now() at time zone 'Asia/Ulaanbaatar')::date) as today;
grant select on ids to authenticated;
create temp table st (k text primary key, v jsonb);
grant all on st to authenticated;

insert into public.branches (id, organization_id, code, name, lat, lng)
select s01, org_a, 'S01', 'Төв', 47.918, 106.917 from ids
union all select s02, org_a, 'S02', 'Зайсан', null, null from ids
union all select sb1, org_b, 'B01', 'Б салбар', null, null from ids;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
select public.create_staff_member((select org_a from ids), jsonb_build_object(
  'display_name', 'Кассчин', 'username', 'dcash', 'pin', '5938', 'role', 'cashier', 'branch_id', (select s01 from ids)));
select public.create_staff_member((select org_a from ids), jsonb_build_object(
  'display_name', 'Менежер', 'username', 'dmgr', 'pin', '7314', 'role', 'branch_manager', 'branch_id', (select s01 from ids)));
reset role;
update public.memberships set user_id = '00000000-0000-0000-0000-0000000d0003' where username = 'dcash';
update public.memberships set user_id = '00000000-0000-0000-0000-0000000d0004' where username = 'dmgr';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
insert into st select 'unit', to_jsonb((select u.id from public.units u where u.organization_id = (select org_a from ids) and u.code = 'ш'));
select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Ногоон цай', 'base_unit_id', (select v #>> '{}' from st where k = 'unit'),
  'variants', jsonb_build_array(jsonb_build_object('sku', 'DTEA-1'))));
select public.upsert_product((select org_a from ids), jsonb_build_object(
  'name', 'Талх', 'base_unit_id', (select v #>> '{}' from st where k = 'unit'),
  'variants', jsonb_build_array(jsonb_build_object('sku', 'DBRD-1'))));
reset role;
create temp table vids as
select (select id from public.product_variants where sku = 'DTEA-1') as tea,
       (select id from public.product_variants where sku = 'DBRD-1') as brd;
grant select on vids to authenticated;

-- Цайнд өртөг (1,000₮), талхад өртөггүй → «өртөг тодорхойгүй мөр»
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
select public.post_stock_document((select org_a from ids), jsonb_build_object(
  'id', '0d000000-0000-0000-0000-00000000f001', 'kind', 'receipt', 'branch_id', (select s01 from ids),
  'lines', jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'qty', 100, 'unit_cost', 1000))));

-- Өчигдөр: 1 баримт 5,000₮. Өнөөдөр 10:30: 2 баримт (цай 3×2,500 + талх 1×1,500 = 9,000; цай 1×2,500 карт),
-- 14:10: цай 1-ийн буцаалт (2,500)
create or replace function pg_temp.sale(p_id text, p_branch uuid, p_at timestamptz, p_kind text, p_items jsonb, p_pay jsonb)
returns jsonb language sql as $$
  select public.record_sale(jsonb_build_object('id', p_id, 'organization_id', (select org_a from ids),
    'branch_id', p_branch, 'sold_at', p_at, 'kind', p_kind, 'source', 'manual', 'items', p_items, 'payments', p_pay));
$$;
select pg_temp.sale('018f0000-0000-7000-8000-0000000d0001', (select s01 from ids),
  ((select today from ids) - 1 + time '11:00') at time zone 'Asia/Ulaanbaatar', 'sale',
  jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'qty', 2, 'unit_price', 2500)),
  '[{"method":"cash","amount":5000}]');
select pg_temp.sale('018f0000-0000-7000-8000-0000000d0002', (select s01 from ids),
  ((select today from ids) + time '10:30') at time zone 'Asia/Ulaanbaatar', 'sale',
  jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'qty', 3, 'unit_price', 2500),
                    jsonb_build_object('variant_id', (select brd from vids), 'qty', 1, 'unit_price', 1500)),
  '[{"method":"cash","amount":9000}]');
select pg_temp.sale('018f0000-0000-7000-8000-0000000d0003', (select s01 from ids),
  ((select today from ids) + time '10:45') at time zone 'Asia/Ulaanbaatar', 'sale',
  jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'qty', 1, 'unit_price', 2500)),
  '[{"method":"card","amount":2500}]');
-- Буцаалтыг менежер (sales.refund) хийнэ
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0004","role":"authenticated"}', true);
select pg_temp.sale('018f0000-0000-7000-8000-0000000d0004', (select s01 from ids),
  ((select today from ids) + time '14:10') at time zone 'Asia/Ulaanbaatar', 'return',
  jsonb_build_array(jsonb_build_object('variant_id', (select tea from vids), 'qty', 1, 'unit_price', 2500)),
  '[{"method":"cash","amount":2500}]');
reset role;

-- ---------------------------------------------------------------------
-- Нэгтгэл: шууд нэмэлт ба дараалал хоослолт
-- ---------------------------------------------------------------------
select is((select net from public.daily_branch_sales where branch_id = (select s01 from ids) and business_date = (select today from ids)),
  9000.00, '1. борлуулалтын RPC өдрийн net-ийг шууд нэмнэ (9,000 + 2,500 − 2,500)');
select is((select count(*)::int from public.daily_variant_sales where branch_id = (select s01 from ids)), 0,
  '2. барааны нэгтгэл хоослолтоос өмнө хоосон');
select is(app.drain_aggregates(), 2, '3. дараалал: 4 мессеж → 2 салбар-өдөр тооцно');
select is((select count(*)::int from pgmq.q_aggregates), 0, '4. боловсруулсан мессеж устсан');
select is(app.drain_aggregates(), 0, '5. хоосон дараалал → юу ч хийхгүй');

select results_eq(
  $$select gross, discounts, returns, net, receipts, return_receipts, items_qty, cogs, cost_missing_lines
      from public.daily_branch_sales where branch_id = (select s01 from ids) and business_date = (select today from ids)$$,
  $$values (11500.00::numeric(16,2), 0.00::numeric(16,2), 2500.00::numeric(16,2), 9000.00::numeric(16,2), 2, 1,
            4.000::numeric(16,3), 3000.0000::numeric(18,4), 1)$$,
  '6. салбар-өдөр бүрэн: буцаалт хасагдсан, тоо 3+1+1−1, өртөг 3×1,000, өртөггүй мөр 1');
select is((select by_payment from public.daily_branch_sales where branch_id = (select s01 from ids) and business_date = (select today from ids)),
  '{"cash": 6500.00, "card": 2500.00}'::jsonb, '7. төлбөрийн хэлбэр (буцаалт бэлнээс хасагдсан)');
select results_eq(
  $$select qty, net from public.daily_variant_sales
     where branch_id = (select s01 from ids) and business_date = (select today from ids) order by net desc$$,
  $$values (3.000::numeric(16,3), 7500.00::numeric(16,2)), (1.000::numeric(16,3), 1500.00::numeric(16,2))$$,
  '8. бараа-өдөр: цай 3 ш 7,500, талх 1 ш 1,500');
select results_eq(
  $$select hour::int, net, receipts from public.hourly_branch_sales
     where branch_id = (select s01 from ids) and business_date = (select today from ids) order by hour$$,
  $$values (10, 11500.00::numeric(16,2), 2), (14, -2500.00::numeric(16,2), 0)$$,
  '9. цагийн нэгтгэл байгууллагын цагийн бүсээр (10 цаг, 14 цаг буцаалт)');
create temp view month_check as
select (select coalesce(sum(net), 0) from public.monthly_variant_sales
         where organization_id = (select org_a from ids) and month = date_trunc('month', (select today from ids))::date) as m,
       (select coalesce(sum(net), 0) from public.daily_variant_sales
         where organization_id = (select org_a from ids) and business_date >= date_trunc('month', (select today from ids))::date
           and business_date < (date_trunc('month', (select today from ids)) + interval '1 month')::date) as d;
select is((select m from month_check), (select d from month_check), '10. сарын нэгтгэл өдрийнхтэй таарна');

-- Хүчингүй болсон баримт дахин тооцоход хасагдана
update public.sales set status = 'voided', voided_at = now(), void_reason = 'тест'
 where id = '018f0000-0000-7000-8000-0000000d0003';
select app.refresh_sales_aggregates((select s01 from ids), (select today from ids));
select is((select net from public.daily_branch_sales where branch_id = (select s01 from ids) and business_date = (select today from ids)),
  6500.00, '11. хүчингүй баримт дахин тооцоход хасагдана');
update public.sales set status = 'completed', voided_at = null, void_reason = null
 where id = '018f0000-0000-7000-8000-0000000d0003';
select app.refresh_sales_aggregates((select s01 from ids), (select today from ids));
select is((select m from month_check), (select d from month_check),
  '41. хүчингүй болгож сэргээсний дараа сарын нэгтгэл (зөрүүгээр) өдрийнхтэй таарна');

-- Борлуулалтгүй салбар-өдөрт мөр үүсгэхгүй
select app.refresh_sales_aggregates((select s02 from ids), (select today from ids));
select is((select count(*)::int from public.daily_branch_sales where branch_id = (select s02 from ids)), 0,
  '12. борлуулалтгүй өдөрт хоосон мөр үүсгэхгүй (өгөгдөлгүй ≠ 0)');

-- ---------------------------------------------------------------------
-- dashboard RPC: эзэмшигч (admin + executive)
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
insert into st select 'd', public.dashboard((select org_a from ids), '{}');
select is((select v ->> 'from' from st where k = 'd'), (select today::text from ids), '13. анхдагч муж = өнөөдөр');
select is((select v #>> '{kpi,net}' from st where k = 'd')::numeric, 9000.00, '14. KPI net');
select is((select v #>> '{kpi,receipts}' from st where k = 'd')::int, 2, '15. KPI баримт');
select is((select v #>> '{prev,net}' from st where k = 'd')::numeric, 5000.00, '16. өмнөх үе = өчигдөр');
select is((select v ->> 'finance' from st where k = 'd'), 'true', '17. удирдлага санхүү харна');
select is((select v #>> '{kpi,cogs}' from st where k = 'd')::numeric, 3000.0000, '18. өртөг харагдана');
select is((select v #>> '{kpi,cost_missing}' from st where k = 'd')::int, 1, '19. өртөггүй мөрийн тоо');
select is(jsonb_array_length((select v -> 'branches' from st where k = 'd')), 2, '20. 2 салбар (Б-ийнх орохгүй)');
select is((select v #>> '{branches,0,code}' from st where k = 'd'), 'S01', '21. ранк: борлуулалттай нь эхэнд');
select is((select v #>> '{branches,1,has_data}' from st where k = 'd'), 'false', '22. S02 өгөгдөлгүй (0 биш)');
select is((select v #>> '{branches,1,net}' from st where k = 'd'), null, '23. өгөгдөлгүй салбарын net = null');
select is((select v #>> '{top,0,product_name}' from st where k = 'd'), 'Ногоон цай', '24. топ бараа');
select is(jsonb_array_length((select v -> 'hours' from st where k = 'd')), 2, '25. цагийн мөр 2');
select is((select v #>> '{payments,card}' from st where k = 'd')::numeric, 2500.00, '26. төлбөрийн хэлбэр');

-- Бүтэн сарын муж: сарын нэгтгэл + ирмэгийн өдөр давхардахгүй
insert into st select 'm', public.dashboard((select org_a from ids), jsonb_build_object(
  'from', date_trunc('month', (select today from ids))::date - 1,
  'to', (date_trunc('month', (select today from ids)) + interval '1 month' - interval '1 day')::date));
select is((select v #>> '{top,0,net}' from st where k = 'm')::numeric,
  (select sum(net) from public.daily_variant_sales
    where variant_id = (select tea from vids)
      and business_date between date_trunc('month', (select today from ids))::date - 1
                            and (date_trunc('month', (select today from ids)) + interval '1 month' - interval '1 day')::date),
  '27. сар + ирмэг өдрийн топ дүн давхардалгүй');

select throws_ok($$ select public.dashboard((select org_a from ids), '{"from":"2026-01-01","to":"2027-06-01"}') $$,
  '22023', null, '28. 366 хоногоос урт муж татгалзана');
select throws_ok($$ select public.dashboard((select org_a from ids), '{"from":"бурууу"}') $$,
  '22023', null, '29. буруу огноо');
select throws_ok($$ select public.dashboard((select org_b from ids), '{}') $$,
  '42501', null, '30. өөр байгууллагын дашбоард харахгүй');

-- Шууд хүснэгтээс өртөг уншихгүй
select throws_ok('select cogs from public.monthly_variant_sales', '42501', null, '31. сарын нэгтгэлийн өртөг нуугдсан');
select is((select count(*)::int from public.monthly_variant_sales), 2, '32. сарын нэгтгэл өөрийн байгууллагад уншигдана');

-- Б-ийн эзэмшигч А-ийн нэгтгэлийг харахгүй
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0002","role":"authenticated"}', true);
select is((select count(*)::int from public.monthly_variant_sales), 0, '33. тенант: сарын нэгтгэл');
select is(jsonb_array_length(public.dashboard((select org_b from ids), '{}') -> 'branches'), 1, '34. Б өөрийн 1 салбарыг харна');

-- Менежер: зөвхөн S01, санхүүгүй
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0004","role":"authenticated"}', true);
insert into st select 'g', public.dashboard((select org_a from ids), '{}');
select is(jsonb_array_length((select v -> 'branches' from st where k = 'g')), 1, '35. менежер зөвхөн өөрийн салбар');
select is((select v #>> '{kpi,cogs}' from st where k = 'g'), null, '36. менежерт өртөг харагдахгүй');
select is((select v #>> '{top,0,cogs}' from st where k = 'g'), null, '37. менежерт барааны өртөг харагдахгүй');
select is((select count(*)::int from public.monthly_variant_sales), 0,
  '42. салбарын хүрээтэй менежер байгууллагын сарын нэгтгэлийг уншихгүй');
select throws_ok(format($$ select public.dashboard(%L, jsonb_build_object('branch_id', %L)) $$,
  (select org_a from ids), (select s02 from ids)), '42501', null, '38. менежер өөр салбар сонговол эрхгүй');

-- Кассчин: дашбоард эрхгүй
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0003","role":"authenticated"}', true);
select throws_ok(format($$ select public.dashboard(%L, '{}') $$, (select org_a from ids)), '42501', null,
  '39. кассчин дашбоард харахгүй');
reset role;

-- Admin (executive-гүй) → санхүүгүй
delete from public.role_assignments ra using public.roles r, public.memberships m
 where ra.role_id = r.id and r.code = 'executive' and ra.membership_id = m.id
   and m.user_id = '00000000-0000-0000-0000-0000000d0001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
select is(public.dashboard((select org_a from ids), '{}') ->> 'finance', 'false', '40. админ санхүү харахгүй (executive-гүй)');
insert into st select 'y', public.dashboard((select org_a from ids), '{"preset":"yesterday"}');
select ok((select (v ->> 'from')::date = (v ->> 'today')::date - 1 and (v #>> '{kpi,net}')::numeric = 5000 from st where k = 'y'),
  '43. «өчигдөр» муж DB-ийн цагийн бүсээр, өчигдрийн дүн 5,000');
select ok((select (v ->> 'to')::date = date_trunc('month', (v ->> 'today')::date)::date - 1
              and (v ->> 'from')::date = date_trunc('month', (v ->> 'to')::date)::date
             from (select public.dashboard((select org_a from ids), '{"preset":"prev_month"}') v) x),
  '44. «өмнөх сар» бүтэн сар');
select throws_ok(format($$ select public.dashboard(%L, '{"preset":"forever"}') $$, (select org_a from ids)),
  '22023', null, '45. үл мэдэх муж');
reset role;

select * from finish();
rollback;
