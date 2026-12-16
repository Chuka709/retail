-- import_fix_rows: засагдсан мөрүүдийн дугаарыг (≤ 1000) буцаана. Хөтөч дахин шалгасны дараа зөвхөн эдгээр
-- мөрийн төлөвийг уншиж «засагдсан / өөр шалтгаанаар алдаатай хэвээр» гэж хэрэглэгчид тайлбарлана
-- (жишээ нь S02 салбарыг S01 болгоход тэр салбарт ижил бараа файлд давхардах).
-- Бусад нь 20261215000700-тай ижил.
-- Мөн олдоогүй утгыг солиход өөр алдаа үлдсэн мөрүүдийг ч засагдсанд тооцож буцаана (өмнө нь тоологдохгүй байсан).
create or replace function public.import_fix_rows(p_batch uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b         public.import_batches;
  v_fields  text[];
  v_rows    jsonb := coalesce(p -> 'rows', '[]'::jsonb);
  v_skip    jsonb := coalesce(p -> 'skip', '[]'::jsonb);
  v_unskip  jsonb := coalesce(p -> 'unskip', '[]'::jsonb);
  v_rep     jsonb := p -> 'replace';
  v_field   text;
  v_code    text;
  v_from    text;
  v_to      text;
  v_n       int := 0;
  v_k       int;
begin
  b := app.import_batch_for(p_batch);
  if b.status <> 'validated' then
    raise exception 'Багц засах төлөвт биш' using errcode = '22023', hint = 'import.bad_state';
  end if;
  if jsonb_typeof(v_rows) <> 'array' or jsonb_typeof(v_skip) <> 'array' or jsonb_typeof(v_unskip) <> 'array'
     or jsonb_array_length(v_rows) > 200 or jsonb_array_length(v_skip) > 1000 or jsonb_array_length(v_unskip) > 1000
     or (v_rep is not null and jsonb_typeof(v_rep) <> 'object') then
    raise exception 'Засвар буруу' using errcode = '22023', hint = 'import.bad_fix';
  end if;
  v_fields := app.import_fields(b.entity::text);

  -- Хамаарах мөрүүд (баримтын дугаарыг засварын өмнө ба дараа хоёуланг нь тэмдэглэнэ).
  create temp table if not exists _fix (row_id bigint primary key, receipt_old text) on commit drop;
  truncate pg_temp._fix;

  -- 1. Мөрийг бүтнээр нь солих (зөвхөн алдаатай, батлагдаагүй мөр).
  if jsonb_array_length(v_rows) > 0 then
    if exists (select 1 from jsonb_array_elements(v_rows) x
                where jsonb_typeof(x -> 'row_no') <> 'number' or jsonb_typeof(x -> 'normalized') <> 'object'
                   or app.import_keep(b.entity::text, x -> 'normalized') = '{}'::jsonb) then
      raise exception 'Засвар буруу' using errcode = '22023', hint = 'import.bad_fix';
    end if;
    with x as (
      select distinct on ((v ->> 'row_no')::int) (v ->> 'row_no')::int as row_no, v
        from jsonb_array_elements(v_rows) v
    ), old as (
      select r.id, r.normalized ->> 'receipt' as receipt_old, x.v
        from public.import_rows r join x on x.row_no = r.row_no
       where r.batch_id = b.id and r.status = 'error' and r.committed_at is null
    ), upd as (
      update public.import_rows r set
             normalized = app.import_keep(b.entity::text, old.v -> 'normalized'),
             raw = app.import_keep(b.entity::text, coalesce(old.v -> 'raw', old.v -> 'normalized')),
             status = null, errors = null
        from old where r.id = old.id
      returning r.id, old.receipt_old
    )
    insert into pg_temp._fix select id, receipt_old from upd on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;

  -- 2. Олдоогүй утгыг солих: салбар, нэгж (тухайн утгаар), бараа (SKU, эсвэл SKU-гүй бол бар кодоор).
  if v_rep is not null then
    v_field := v_rep ->> 'field';
    v_from := btrim(v_rep ->> 'from');
    v_to := btrim(v_rep ->> 'to');
    v_code := case v_field when 'branch' then 'unknown_branch' when 'unit' then 'unknown_unit'
                           when 'sku' then 'unknown_product' end;
    if v_code is null or not (v_field = any (v_fields)) or coalesce(v_from, '') = ''
       or coalesce(v_to, '') = '' or length(v_to) > 120 then
      raise exception 'Засвар буруу' using errcode = '22023', hint = 'import.bad_fix';
    end if;
    if v_field = 'sku' then v_to := upper(v_to); end if;
    with tgt as (
      select r.id,
             (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(r.errors) e
               where e ->> 'field' <> v_field) as rest
        from public.import_rows r
       where r.batch_id = b.id and r.status = 'error' and r.committed_at is null
         and r.errors @> jsonb_build_array(jsonb_build_object('field', v_field, 'code', v_code))
         and case when v_field = 'sku'
                  then coalesce(upper(r.normalized ->> 'sku'), r.normalized ->> 'barcode') = v_from
                       or coalesce(upper(r.normalized ->> 'sku'), r.normalized ->> 'barcode') = upper(v_from)
                  else lower(btrim(r.normalized ->> v_field)) = lower(v_from) end
    ), upd as (
      update public.import_rows r set
             normalized = case when v_field = 'sku'
                               then (r.normalized - 'sku' - 'barcode') || jsonb_build_object('sku', v_to)
                               else r.normalized || jsonb_build_object(v_field, v_to) end,
             raw = case when v_field = 'sku'
                        then (r.raw - 'sku' - 'barcode') || jsonb_build_object('sku', v_to)
                        else r.raw || jsonb_build_object(v_field, v_to) end,
             status = case when tgt.rest = '[]'::jsonb then null else r.status end,
             errors = case when tgt.rest = '[]'::jsonb then null else tgt.rest end
        from tgt where r.id = tgt.id
      returning r.id, r.status, r.normalized ->> 'receipt' as receipt
    )
    insert into pg_temp._fix select id, receipt from upd on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;

  -- 3. Алгасах / буцааж оруулах. Алдааг хадгална (хөтөчийн алдаа алдагдахгүй).
  if jsonb_array_length(v_skip) > 0 then
    with upd as (
      update public.import_rows r set status = 'skipped'
       where r.batch_id = b.id and r.status = 'error' and r.committed_at is null
         and r.row_no in (select (x #>> '{}')::int from jsonb_array_elements(v_skip) x where jsonb_typeof(x) = 'number')
      returning r.id, r.normalized ->> 'receipt' as receipt
    )
    insert into pg_temp._fix select id, receipt from upd on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;
  if jsonb_array_length(v_unskip) > 0 then
    with upd as (
      update public.import_rows r set status = 'error'
       where r.batch_id = b.id and r.status = 'skipped' and r.committed_at is null
         and r.row_no in (select (x #>> '{}')::int from jsonb_array_elements(v_unskip) x where jsonb_typeof(x) = 'number')
      returning r.id, r.normalized ->> 'receipt' as receipt
    )
    insert into pg_temp._fix select id, receipt from upd on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end if;

  if v_n = 0 then
    return jsonb_build_object('changed', 0, 'status', b.status);
  end if;

  -- 4. Дахин шалгах мөрүүд: засагдсан мөр + файл доторх давхардлын алдаатай мөрүүд (хос нь өөрчлөгдсөн байж болно);
  -- борлуулалтад засагдсан мөрийн баримтын бүх мөр (баримт бүтнээрээ орох/үл орох шийдвэр өөрчлөгдөнө).
  update public.import_rows r set
         normalized = app.import_keep(b.entity::text, r.normalized), status = null, errors = null
   where r.batch_id = b.id and r.committed_at is null
     and (
       (r.id in (select f.row_id from pg_temp._fix f) and (r.status is null or app.import_recheckable(r.errors)))
       or (b.entity <> 'sales' and r.status = 'error' and app.import_recheckable(r.errors)
           and r.errors @> '[{"code":"dup_in_file"}]'::jsonb)
       or (b.entity = 'sales'
           and btrim(r.normalized ->> 'receipt') in (
                 select btrim(f.receipt_old) from pg_temp._fix f where f.receipt_old is not null
                 union
                 select btrim(x.normalized ->> 'receipt') from public.import_rows x
                  where x.id in (select f.row_id from pg_temp._fix f) and x.normalized ? 'receipt')
           and (r.status in ('new', 'update', 'unchanged') or (r.status = 'error' and app.import_recheckable(r.errors))))
     );

  update public.import_batches set status = 'parsing', checked_upto = 0 where id = b.id;
  return jsonb_build_object('changed', v_n, 'status', 'parsing', 'rows', coalesce((
    select jsonb_agg(t.row_no order by t.row_no) from (
      select r.row_no from public.import_rows r join pg_temp._fix f on f.row_id = r.id
       order by r.row_no limit 1000) t), '[]'::jsonb));
end $$;
revoke all on function public.import_fix_rows(uuid, jsonb) from public, anon;
grant execute on function public.import_fix_rows(uuid, jsonb) to authenticated;
