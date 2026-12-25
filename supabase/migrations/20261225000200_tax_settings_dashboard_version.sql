-- =====================================================================
-- 1.9 Бэхжүүлэлт:
--   1) Татвар ба борлуулалтын тохиргоо: НӨАТ/НХАТ төлөгч эсэх, хувь, сөрөг үлдэгдэл, API-ийн хязгаар.
--      organizations-ийг шууд UPDATE хийх эрхгүй (баганын эрх) тул зөвхөн энэ RPC-ээр (settings.manage).
--   2) dashboard_version: самбар 5 секунд тутам энэ жижиг асуулгаар өөрчлөлт байгаа эсэхийг шалгаж,
--      өөрчлөгдсөн үед л бүтэн самбарыг уншина (Realtime-гүй, free plan-д ачаалал бага).
-- =====================================================================
create or replace function public.update_org_sales_settings(p_org uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_vat   numeric := coalesce((p ->> 'vat_rate')::numeric, 0.10);
  v_ctax  numeric := coalesce((p ->> 'city_tax_rate')::numeric, 0);
  v_neg   text := coalesce(p ->> 'negative_stock', 'allow_flag');
  v_rate  int := coalesce((p ->> 'api_rate_per_minute')::int, 600);
  v_out   public.organizations%rowtype;
begin
  if not app.has_permission(p_org, 'settings.manage') then
    raise exception 'Тохиргоо засах эрхгүй' using errcode = '42501', hint = 'auth.no_permission';
  end if;
  if v_vat < 0 or v_vat > 0.5 or v_ctax < 0 or v_ctax > 0.1 then
    raise exception 'Татварын хувь буруу' using errcode = '22023', hint = 'settings.bad_tax_rate';
  end if;
  if v_neg not in ('allow_flag', 'block') then
    raise exception 'Сөрөг үлдэгдлийн тохиргоо буруу' using errcode = '22023', hint = 'settings.bad_value';
  end if;
  if v_rate not between 1 and 10000 then
    raise exception 'API хязгаар буруу' using errcode = '22023', hint = 'settings.bad_value';
  end if;

  update public.organizations
     set is_vat_payer = coalesce((p ->> 'is_vat_payer')::boolean, is_vat_payer),
         is_city_tax_payer = coalesce((p ->> 'is_city_tax_payer')::boolean, is_city_tax_payer),
         settings = settings || jsonb_build_object('vat_rate', v_vat, 'city_tax_rate', v_ctax,
                                                   'negative_stock', v_neg, 'api_rate_per_minute', v_rate)
   where id = p_org
  returning * into v_out;
  return jsonb_build_object('is_vat_payer', v_out.is_vat_payer, 'is_city_tax_payer', v_out.is_city_tax_payer,
                            'settings', v_out.settings);
end $$;
revoke all on function public.update_org_sales_settings(uuid, jsonb) from public, anon;
grant execute on function public.update_org_sales_settings(uuid, jsonb) to authenticated;

-- Invoker: RLS (салбарын хүрээ) хэвээр. Өнөөдөр, өчигдрийн салбар-өдрийн хамгийн сүүлийн өөрчлөлт.
create or replace function public.dashboard_version(p_org uuid, p_branch uuid default null) returns text
language sql stable security invoker set search_path = '' as $$
  select coalesce(max(d.updated_at)::text, '') || ':' || count(*)
    from public.daily_branch_sales d
   where d.organization_id = p_org
     and d.business_date >= (select (now() at time zone o.timezone)::date - 1
                               from public.organizations o where o.id = p_org)
     and (p_branch is null or d.branch_id = p_branch);
$$;
revoke all on function public.dashboard_version(uuid, uuid) from public, anon;
grant execute on function public.dashboard_version(uuid, uuid) to authenticated;
