-- Ажилтныг нэр + PIN-ээр үүсгэх, PIN шалгах, түгжээ, IP хязгаар, эрх.
begin;
select plan(31);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000d0001', 'admin@example.mn'),
  ('00000000-0000-0000-0000-0000000d0002', 'cashier-user@example.mn'),
  ('00000000-0000-0000-0000-0000000d0003', 'other-admin@example.mn');

-- Хоёр байгууллага: эзэмшигч нь create_organization-оор admin эрх авна.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Пин Маркет","slug":"pin-market"}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0003","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Өөр Маркет","slug":"other-market"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug in ('pin-market', 'other-market');
insert into public.branches (id, organization_id, code, name)
select '0d000000-0000-0000-0000-000000000b01', id, 'S01', 'Төв' from public.organizations where slug = 'pin-market';

-- Сул PIN
select ok(app.pin_is_weak('1234'), '1234 сул');
select ok(app.pin_is_weak('0000'), '0000 сул');
select ok(app.pin_is_weak('987654'), '987654 сул');
select ok(app.pin_is_weak('12a4'), 'үсэгтэй PIN хүчингүй');
select ok(not app.pin_is_weak('4827'), '4827 зөв');

-- Админ ажилтан үүсгэнэ
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);

select is(
  public.create_staff_member((select id from public.organizations where slug = 'pin-market'),
    '{"display_name":"Болд","username":"Bold","pin":"4827","role":"cashier","branch_id":"0d000000-0000-0000-0000-000000000b01"}') ->> 'username',
  'bold', 'ажилтан үүсэв, нэр жижиг үсэгт шилжсэн');
select lives_ok(
  $$ select public.create_staff_member((select id from public.organizations where slug = 'pin-market'),
       '{"display_name":"Сараа","username":"сараа","pin":"582913","role":"branch_manager"}') $$,
  'кирилл нэвтрэх нэр, менежер');
select throws_ok(
  $$ select public.create_staff_member((select id from public.organizations where slug = 'pin-market'),
       '{"display_name":"Болд 2","username":"bold","pin":"4827"}') $$,
  'P0001', null, 'давхар нэвтрэх нэр');
select throws_ok(
  $$ select public.create_staff_member((select id from public.organizations where slug = 'pin-market'),
       '{"display_name":"Дорж","username":"dorj","pin":"1111"}') $$,
  'P0001', null, 'сул PIN хориотой');
select throws_ok(
  $$ select public.create_staff_member((select id from public.organizations where slug = 'pin-market'),
       '{"display_name":"Дорж","username":"dorj","pin":"4827","role":"admin"}') $$,
  'P0001', null, 'PIN-тэй ажилтанд admin үүрэг өгөхгүй');
select throws_ok(
  $$ select public.create_staff_member((select id from public.organizations where slug = 'pin-market'),
       '{"display_name":"Дорж","username":"dorj","pin":"4827","branch_id":"0d000000-0000-0000-0000-0000000000ff"}') $$,
  'P0001', null, 'өөр/байхгүй салбар');

-- PIN hash клиентэд харагдахгүй
select throws_ok(
  $$ select pin_hash from public.memberships where username = 'bold' $$,
  '42501', null, 'pin_hash баганыг уншихгүй');
select is((select username from public.memberships where username = 'bold'), 'bold', 'username уншигдана');

-- Өөр байгууллагын админ хандахгүй
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0003","role":"authenticated"}', true);
select throws_ok(
  $$ select public.create_staff_member((select id from public.organizations where slug = 'pin-market'),
       '{"display_name":"Хулгай","username":"thief","pin":"4827"}') $$,
  '42501', null, 'өөр байгууллагад ажилтан үүсгэхгүй');
reset role;
select throws_ok(
  format($$ select public.reset_staff_pin(%L, '5938') $$, (select id from public.memberships where username = 'bold')),
  '42501', null, 'нэвтрээгүй PIN солихгүй');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0003","role":"authenticated"}', true);
select throws_ok(
  format($$ select public.reset_staff_pin(%L, '5938') $$, (select id from public.memberships where username = 'bold')),
  '42501', null, 'өөр байгууллагын ажилтны PIN солихгүй');

-- verify_staff_pin нь authenticated/anon-д хаалттай
select throws_ok(
  $$ select public.verify_staff_pin('pin-market', 'bold', '4827', repeat('a', 64)) $$,
  '42501', null, 'authenticated PIN шалгах RPC дуудахгүй');
reset role;
set local role anon;
select throws_ok(
  $$ select public.verify_staff_pin('pin-market', 'bold', '4827', repeat('a', 64)) $$,
  '42501', null, 'anon PIN шалгах RPC дуудахгүй');
reset role;

set local role service_role;
select is(public.verify_staff_pin('pin-market', 'bold', '4827', repeat('a', 64)) ->> 'ok', 'true', 'зөв PIN');
select is(public.verify_staff_pin('PIN-MARKET', ' Bold ', '4827', repeat('a', 64)) ->> 'ok', 'true',
  'байгууллага, нэрийн том үсэг, зай хамаарахгүй');
select is(public.verify_staff_pin('other-market', 'bold', '4827', repeat('a', 64)) ->> 'reason', 'invalid',
  'өөр байгууллагаар нэвтрэхгүй');
select is(public.verify_staff_pin('pin-market', 'bold', '9999', repeat('a', 64)) ->> 'reason', 'invalid', 'буруу PIN');
select public.verify_staff_pin('pin-market', 'bold', '9999', repeat('a', 64)) from generate_series(1, 3);
select is(public.verify_staff_pin('pin-market', 'bold', '9999', repeat('a', 64)) ->> 'reason', 'locked',
  '5 дахь буруу оролдлогоор түгжигдэнэ');
select is(public.verify_staff_pin('pin-market', 'bold', '4827', repeat('a', 64)) ->> 'reason', 'locked',
  'түгжигдсэн үед зөв PIN ч ажиллахгүй');

-- IP хязгаар: нэг IP 20 буруу (байхгүй нэрээр ч тоологдоно)
select public.verify_staff_pin('pin-market', 'nobody', '4827', repeat('b', 64)) from generate_series(1, 20);
select is(public.verify_staff_pin('pin-market', 'сараа', '582913', repeat('b', 64)) ->> 'reason', 'rate_limited',
  'IP хязгаар хэтэрвэл зөв PIN ч хүлээнэ');
select is(public.verify_staff_pin('pin-market', 'сараа', '582913', repeat('c', 64)) ->> 'ok', 'true',
  'өөр IP-д нөлөөлөхгүй');
reset role;

-- Админ PIN солиход түгжээ арилна; идэвхгүй болгоход нэвтрэхгүй
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
select public.reset_staff_pin((select id from public.memberships where username = 'bold'), '5938');
reset role;
set local role service_role;
select is(public.verify_staff_pin('pin-market', 'bold', '5938', repeat('d', 64)) ->> 'ok', 'true', 'шинэ PIN, түгжээ арилсан');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0001","role":"authenticated"}', true);
select public.set_staff_active((select id from public.memberships where username = 'bold'), false);
reset role;
set local role service_role;
select is(public.verify_staff_pin('pin-market', 'bold', '5938', repeat('d', 64)) ->> 'reason', 'invalid',
  'идэвхгүй ажилтан нэвтрэхгүй');

-- auth хэрэглэгч холбох: нэг л удаа
select ok(public.attach_staff_user((select id from public.memberships where username = 'сараа'),
                                   '00000000-0000-0000-0000-0000000d0002'), 'auth хэрэглэгч холбогдсон');
select ok(not public.attach_staff_user((select id from public.memberships where username = 'сараа'),
                                       '00000000-0000-0000-0000-0000000d0001'), 'дахин холбохгүй');
reset role;

-- Ажилтны данс байгууллага үүсгэхгүй
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000d0002","role":"authenticated","app_metadata":{"staff":true}}', true);
select throws_ok(
  $$ select public.create_organization('{"display_name":"Кассын байгууллага","slug":"cashier-org"}') $$,
  '42501', null, 'ажилтны данс байгууллага үүсгэхгүй');
reset role;

select * from finish();
rollback;
