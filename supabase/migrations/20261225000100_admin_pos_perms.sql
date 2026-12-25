-- 1.8 нэмэлт: Админ (ихэвчлэн эзэмшигч) кассанд өөрөө суух боломжтой болно — жижиг дэлгүүрт элбэг.
-- Системийн «Админ» загвар болон одоо байгаа бүх байгууллагын «Админ» үүрэгт shift.manage (ээлж нээх/хаах),
-- sales.refund (буцаалт), sales.discount (хөнгөлөлт) нэмнэ, хязгааргүй. Шинэ байгууллага загвараас хуулна.
-- Давхардахгүй (on conflict do nothing). «Эрх» → «Үүргүүд» хуудаснаас хасах эсвэл хязгаар тавьж болно.
insert into public.role_permissions (role_id, permission_code)
select r.id, p.code
  from public.roles r
 cross join (values ('shift.manage'), ('sales.refund'), ('sales.discount')) as p(code)
 where r.code = 'admin' and r.is_system and r.archived_at is null
on conflict (role_id, permission_code) do nothing;
