-- Импортын алдаатай мөрийг газар дээр нь засах: мөр засах, олдоогүй утгыг бүх мөрт солих, алгасах, эрх, төлөв.
begin;
select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000c0001', 'owner-fix@example.mn'),
  ('00000000-0000-0000-0000-0000000c0002', 'other-fix@example.mn');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0001","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Засах Маркет","slug":"fix-a"}');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0002","role":"authenticated"}', true);
select public.create_organization('{"display_name":"Өөр","slug":"fix-b"}');
reset role;
update public.organizations set status = 'active', onboarding_step = 5 where slug in ('fix-a', 'fix-b');
insert into public.branches (organization_id, code, name)
select id, 'S01', 'Төв' from public.organizations where slug = 'fix-a';

create temp table st (k text primary key, id uuid);
grant all on st to authenticated;
create temp table org as select id from public.organizations where slug = 'fix-a';
grant select on org to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0001","role":"authenticated"}', true);

create function pg_temp.batch(p_k text, p_entity text, p_rows jsonb) returns void language plpgsql as $$
begin
  insert into st values (p_k, (public.import_create_batch((select id from org), jsonb_build_object(
    'entity', p_entity, 'file_name', p_k || '.csv', 'file_sha256', md5(p_k) || md5(p_k),
    'total_rows', jsonb_array_length(p_rows), 'mapping', '{}')) ->> 'id')::uuid);
  perform public.import_stage_rows((select id from st where k = p_k), p_rows);
  perform public.import_validate((select id from st where k = p_k));
end $$;
create function pg_temp.b(p_k text) returns uuid language sql as $$ select id from st where k = p_k $$;
create function pg_temp.st(p_k text, p_row int) returns text language sql as $$
  select status::text from public.import_rows where batch_id = pg_temp.b(p_k) and row_no = p_row $$;

-- ---------------------------------------------------------------------
-- Бараа
-- ---------------------------------------------------------------------
select pg_temp.batch('p', 'products', '[
  {"row_no":2,"raw":{"name":"Цай"},"normalized":{"name":"Цай","sku":"CAI-1","unit":"ш","price":"1000"}},
  {"row_no":3,"raw":{"name":"Ус","unit":"шуудай"},"normalized":{"name":"Ус","sku":"UND-1","unit":"шуудай"}},
  {"row_no":4,"raw":{"sku":"NEW-1"},"normalized":{"sku":"NEW-1"}},
  {"row_no":5,"raw":{"name":"Талх"},"normalized":{"name":"Талх","sku":"TAL-1","barcode":"111111"}},
  {"row_no":6,"raw":{"name":"Талх 2"},"normalized":{"name":"Талх 2","sku":"TAL-2","barcode":"111111"}},
  {"row_no":7,"raw":{"name":"Сүү","vat":"15%"},"normalized":{"name":"Сүү","sku":"SUU-1"},"errors":[{"field":"vat","code":"bad_vat","value":"15%"}]}
]'::jsonb);
select is((select error_rows from public.import_batches where id = pg_temp.b('p')), 4, '1. 4 алдаатай мөр');
select is(public.import_unknown_values(pg_temp.b('p')), '[{"field":"unit","value":"шуудай","count":1}]'::jsonb,
  '2. олдоогүй нэгж «шуудай» 1 мөр');

select is((public.import_fix_rows(pg_temp.b('p'), '{"replace":{"field":"unit","from":"ШУУДАЙ","to":"ш"}}') ->> 'changed')::int, 1,
  '3. нэгжийг солиход 1 мөр өөрчлөгдөнө');
select is((select status::text from public.import_batches where id = pg_temp.b('p')), 'parsing', '4. багц дахин шалгах төлөвт');
select throws_ok($$ select public.import_commit(pg_temp.b('p')) $$, '22023', null, '5. дахин шалгахаас өмнө батлахгүй');
select is(public.import_validate(pg_temp.b('p')) ->> 'error', '3', '6. дахин шалгахад 3 алдаа үлдэнэ');
select is(pg_temp.st('p', 3), 'new', '7. нэгж засагдсан мөр шинэ');

select public.import_fix_rows(pg_temp.b('p'), '{"rows":[
  {"row_no":4,"raw":{"name":"Сүү 1л","sku":"NEW-1"},"normalized":{"name":"Сүү 1л","sku":"NEW-1","unit":"ш"}},
  {"row_no":6,"raw":{"name":"Талх 2","barcode":"222222"},"normalized":{"name":"Талх 2","sku":"TAL-2","barcode":"222222","branch_id":"x"}}]}');
select is(public.import_validate(pg_temp.b('p')) ->> 'error', '1', '8. нэр, бар код засахад зөвхөн НӨАТ-ын алдаа үлдэнэ');
select ok(not (select normalized ? 'branch_id' from public.import_rows where batch_id = pg_temp.b('p') and row_no = 6),
  '9. илүү түлхүүр хадгалагдахгүй');
select is((select raw ->> 'barcode' from public.import_rows where batch_id = pg_temp.b('p') and row_no = 6), '222222',
  '10. харуулах утга шинэчлэгдэнэ');
select is(pg_temp.st('p', 7), 'error', '11. хөтөчийн алдаатай мөрийг (НӨАТ) дахин шалгахгүй, алдаа хэвээр');

select public.import_fix_rows(pg_temp.b('p'), '{"skip":[7, 2]}');
select is(public.import_validate(pg_temp.b('p')) ->> 'done', 'true', '12. алдаатай мөр л алгасагдана');
select is((select (error_rows, skipped_rows)::text from public.import_batches where id = pg_temp.b('p')), '(0,1)',
  '13. багцын тоо: 0 алдаа, 1 алгассан');
select public.import_fix_rows(pg_temp.b('p'), '{"unskip":[7]}');
select public.import_validate(pg_temp.b('p'));
select is(pg_temp.st('p', 7), 'error', '14. буцаасан мөр алдаагаа хадгална');
select public.import_fix_rows(pg_temp.b('p'), '{"skip":[7]}');
select public.import_validate(pg_temp.b('p'));
select is((public.import_commit(pg_temp.b('p')) ->> 'committed')::int, 5, '15. 5 бараа батлагдана');
select throws_ok($$ select public.import_fix_rows(pg_temp.b('p'), '{"skip":[7]}') $$, '22023', null,
  '16. батлагдсан багцыг засахгүй');

-- ---------------------------------------------------------------------
-- Үлдэгдэл: олдоогүй салбарыг бүх мөрт солих, файлд давхардсан болох
-- ---------------------------------------------------------------------
select pg_temp.batch('s', 'stock', '[
  {"row_no":2,"raw":{},"normalized":{"branch":"S01","sku":"CAI-1","qty":"5"}},
  {"row_no":3,"raw":{},"normalized":{"branch":"S02","sku":"CAI-1","qty":"4"}},
  {"row_no":4,"raw":{},"normalized":{"branch":"S02","sku":"UND-1","qty":"3"}},
  {"row_no":5,"raw":{},"normalized":{"branch":"S01","sku":"XXX-9","qty":"2"}}
]'::jsonb);
select is(public.import_unknown_values(pg_temp.b('s')),
  '[{"field":"branch","value":"S02","count":2},{"field":"sku","value":"XXX-9","count":1}]'::jsonb,
  '17. олдоогүй салбар 2 мөр, бараа 1 мөр');
select is(public.import_fix_rows(pg_temp.b('s'), '{"replace":{"field":"branch","from":"S02","to":"S01"}}') - 'status',
  '{"changed":2,"rows":[3,4]}'::jsonb,
  '18. салбарыг 2 мөрт солино, засагдсан мөрийн дугаарыг буцаана');
select public.import_validate(pg_temp.b('s'));
select is(array[pg_temp.st('s', 3), pg_temp.st('s', 4)], array['error', 'new'],
  '19. S01 болсон мөр 3 нь мөр 2-той давхардана, мөр 4 шинэ');
select is((select errors from public.import_rows where batch_id = pg_temp.b('s') and row_no = 3),
  '[{"field":"sku","code":"dup_in_file"}]'::jsonb, '19a. мөр 3-ын шинэ алдаа: файлд давхардсан (хөтөч хэрэглэгчид тайлбарлана)');
select is(public.import_fix_rows(pg_temp.b('s'), '{"rows":[{"row_no":3,"raw":{"branch":"S01","sku":"CAI-1","qty":"4"},"normalized":{"branch":"S01","sku":"CAI-1","qty":"4"}}]}') -> 'rows',
  '[3]'::jsonb, '19b. мөр засахад тэр мөрийн дугаарыг буцаана');
select public.import_validate(pg_temp.b('s'));

-- ---------------------------------------------------------------------
-- Борлуулалт: олдоогүй барааг солиход баримтын бусад мөр ч дахин шалгагдана
-- ---------------------------------------------------------------------
select pg_temp.batch('x', 'sales', '[
  {"row_no":2,"raw":{},"normalized":{"receipt":"R1","sold_at":"2026-12-01T10:00:00","branch":"S01","sku":"CAI-1","qty":"1","price":"1000","payment":"cash"}},
  {"row_no":3,"raw":{},"normalized":{"receipt":"R1","sold_at":"2026-12-01T10:00:00","branch":"S01","barcode":"999","qty":"1","price":"500","payment":"cash"}}
]'::jsonb);
select is(array[pg_temp.st('x', 2), pg_temp.st('x', 3)], array['error', 'error'], '20. баримтын хоёр мөр хоёулаа алдаатай');
select public.import_fix_rows(pg_temp.b('x'), '{"replace":{"field":"sku","from":"999","to":"und-1"}}');
select is(public.import_validate(pg_temp.b('x')) ->> 'new', '2', '21. барааг сонгоход баримт бүтнээрээ шинэ');

-- ---------------------------------------------------------------------
-- Эрх, буруу засвар
-- ---------------------------------------------------------------------
select throws_ok($$ select public.import_fix_rows(pg_temp.b('x'), '{"replace":{"field":"name","from":"a","to":"b"}}') $$,
  '22023', null, '22. зөвшөөрөгдөөгүй талбарыг солихгүй');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c0002","role":"authenticated"}', true);
select throws_ok($$ select public.import_fix_rows(pg_temp.b('x'), '{"skip":[2]}') $$, '42501', null,
  '23. өөр байгууллагын хүн засахгүй');
select throws_ok($$ select public.import_unknown_values(pg_temp.b('x')) $$, '42501', null,
  '24. өөр байгууллагын хүн олдоогүй утгыг харахгүй');

select * from finish();
rollback;
