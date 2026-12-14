-- Бүх public хүснэгтэд RLS асаалттай, anon хандалтгүй байх (01-implementation-phases DoD).
begin;
select plan(3);

select is(
  (select array_agg(tablename::text order by tablename) from pg_tables where schemaname = 'public' and not rowsecurity),
  null,
  'public схемийн бүх хүснэгтэд RLS асаалттай'
);

select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'),
  0,
  'anon ямар ч хүснэгтэд эрхгүй'
);

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'app') and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
  0,
  'security definer функц бүр search_path тогтоосон'
);

select * from finish();
rollback;
