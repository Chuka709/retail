-- =====================================================================
-- 17. Storage: байгууллагын лого
-- public-branding/{organization_id}/logo-light.png — нэвтрэх хуудсанд ч харагдах тул нийтэд уншина.
-- Бичих: тухайн байгууллагын settings.manage эрхтэй хэрэглэгч л.
-- SVG-г зөвшөөрөхгүй (скрипт агуулж болно); PNG, WebP, JPEG, 2 МБ хүртэл.
-- Энгийн Postgres дээр (storage схем байхгүй) алгасна.
-- =====================================================================
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'storage схем байхгүй — алгаслаа';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('public-branding', 'public-branding', true, 2097152, array['image/png','image/webp','image/jpeg'])
  on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  execute $p$
    create policy branding_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'public-branding'
                  and app.has_permission(((storage.foldername(name))[1])::uuid, 'settings.manage'))
  $p$;
  execute $p$
    create policy branding_update on storage.objects for update to authenticated
      using (bucket_id = 'public-branding'
             and app.has_permission(((storage.foldername(name))[1])::uuid, 'settings.manage'))
  $p$;
  execute $p$
    create policy branding_delete on storage.objects for delete to authenticated
      using (bucket_id = 'public-branding'
             and app.has_permission(((storage.foldername(name))[1])::uuid, 'settings.manage'))
  $p$;
end $$;
