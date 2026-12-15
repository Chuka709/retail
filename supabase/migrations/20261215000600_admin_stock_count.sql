-- 1.6 нэмэлт: Админ үүрэг тооллого эхлүүлж, тоолох эрхтэй болно.
-- Системийн «Админ» загвар (organization_id null) болон одоо байгаа бүх байгууллагын «Админ» үүрэгт
-- stock.count нэмнэ. Шинэ байгууллага загвараас хуулдаг тул тэд ч автоматаар авна.
-- Давхардахгүй (on conflict do nothing), дахин ажиллуулахад аюулгүй.
-- Байгууллага «Эрх» → «Үүргүүд» хуудаснаас хүсвэл хасаж болно (save_role).
insert into public.role_permissions (role_id, permission_code)
select r.id, 'stock.count'
  from public.roles r
 where r.code = 'admin' and r.is_system and r.archived_at is null
on conflict (role_id, permission_code) do nothing;
