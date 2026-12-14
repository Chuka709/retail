-- Байгууллага бүртгэх 4 алхам, сешний контекст, тенант тусгаарлалт.
begin;
select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c001', 'owner@example.mn'),
  ('00000000-0000-0000-0000-00000000c002', 'stranger@example.mn');

select ok(exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000c001'),
          'шинэ хэрэглэгчид profiles мөр үүснэ');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000c001","role":"authenticated"}', true);

select ok(public.check_slug_available('ogloo-market'), 'сул URL нэр');
select ok(not public.check_slug_available('admin'), 'хадгалагдсан URL нэр');
select ok(not public.check_slug_available('A'), 'буруу хэлбэр');

select is(
  public.create_organization('{"display_name":"Өглөө Маркет","slug":"ogloo-market","industry":"grocery"}') ->> 'onboarding_step',
  '2', '1-р алхам: байгууллага үүсэв, 2-р алхам руу');

select ok(not public.check_slug_available('ogloo-market'), 'URL нэр эзлэгдсэн');

select throws_ok(
  $$ select public.create_organization('{"display_name":"Давхар","slug":"ogloo-market"}') $$,
  '23505', null, 'давхар URL нэр');

select is((select count(*)::int from public.roles r join public.organizations o on o.id = r.organization_id
            where o.slug = 'ogloo-market'), 4, 'системийн 4 үүрэг хуулагдсан');

select is((select count(*)::int from public.units u join public.organizations o on o.id = u.organization_id
            where o.slug = 'ogloo-market'), 6, 'үндсэн нэгжүүд үүссэн');

select ok(
  (public.get_session_context('ogloo-market') -> 'permissions') @> '["settings.manage","members.manage","reports.finance.view","approvals.decide"]',
  'эзэмшигч admin + executive эрхтэй');

select is(
  public.save_onboarding_step((select id from public.organizations where slug = 'ogloo-market'), 2,
    '{"skip":true}') ->> 'onboarding_step',
  '3', '2-р алхмыг алгасаж болно');

select is(
  public.save_onboarding_step((select id from public.organizations where slug = 'ogloo-market'), 3,
    '{"contacts":{"phone":"+97699112233"},"address":{"province":"Улаанбаатар"}}') ->> 'onboarding_step',
  '4', '3-р алхам хадгалагдсан');

select throws_ok(
  $$ select public.save_onboarding_step((select id from public.organizations where slug = 'ogloo-market'), 4,
       '{"branding":{"primary":"red;}body{display:none"}}') $$,
  '22023', null, 'брэндийн өнгөнд CSS оруулах боломжгүй');

select throws_ok(
  $$ select public.save_onboarding_step((select id from public.organizations where slug = 'ogloo-market'), 4,
       '{"branding":{"primary":"#2347C8","palette":{"light":{"primary":"url(x)"}}}}') $$,
  '22023', null, 'палитрт hex-ээс өөр утга орохгүй');

select is(
  public.save_onboarding_step((select id from public.organizations where slug = 'ogloo-market'), 4,
    '{"branding":{"primary":"#2347C8","palette":{"light":{"primary":"#2347c8"},"dark":{"primary":"#86a2f7"}}}}') ->> 'status',
  'active', '4-р алхмаар бүртгэл дуусч идэвхтэй болно');

select throws_ok(
  $$ update public.organizations set status = 'active', slug = 'hacked' where slug = 'ogloo-market' $$,
  '42501', null, 'status, slug-ийг шууд өөрчлөх боломжгүй');

-- Өөр хэрэглэгч
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000c002","role":"authenticated"}', true);
select is(public.get_session_context('ogloo-market'), null, 'гишүүн бус хүнд контекст null');
select is((select count(*)::int from public.organizations where slug = 'ogloo-market'), 0,
          'гишүүн бус хүн байгууллагыг харахгүй');
select throws_ok(
  $$ select public.save_onboarding_step((select id from public.organizations limit 1), 1, '{"display_name":"x"}') $$,
  '42501', null, 'гишүүн бус хүн бүртгэл засахгүй');

select * from finish();
rollback;
