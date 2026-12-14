-- =====================================================================
-- 11б. Суурь өгөгдөл: зөвшөөрлийн каталог ба системийн загвар үүргүүд
-- Шинэ байгууллага үүсэхэд create_organization() эдгээр үүргийг тухайн байгууллагад хуулна
-- (байгууллага өөрийн хувилбарыг засна, загвар өөрчлөгдөхгүй).
-- =====================================================================
insert into public.permissions (code, module, description) values
  ('dashboard.view',          'dashboard',    'Дашбоард харах'),
  ('reports.view',            'reports',      'Борлуулалт, үлдэгдлийн тайлан харах'),
  ('reports.finance.view',    'reports',      'Өртөг, ашиг, маржин харах'),
  ('sales.create',            'sales',        'Борлуулалт бүртгэх'),
  ('sales.refund',            'sales',        'Буцаалт хийх'),
  ('sales.void',              'sales',        'Баримт хүчингүй болгох'),
  ('sales.discount',          'sales',        'Хөнгөлөлт өгөх (хязгаартай)'),
  ('shift.manage',            'sales',        'Ээлж нээх, хаах'),
  ('approvals.decide',        'approvals',    'Хүсэлт батлах, татгалзах'),
  ('catalog.manage',          'catalog',      'Бараа, ангилал, брэнд засах'),
  ('price.update',            'catalog',      'Үнэ өөрчлөх'),
  ('stock.view',              'stock',        'Үлдэгдэл харах'),
  ('stock.adjust',            'stock',        'Үлдэгдэл засварлах'),
  ('stock.count',             'stock',        'Тооллого хийх'),
  ('stock.settings',          'stock',        'Доод үлдэгдэл, салбарт зарах эсэх'),
  ('stock.transfer.create',   'stock',        'Шилжүүлэг үүсгэх'),
  ('stock.transfer.approve',  'stock',        'Шилжүүлэг батлах'),
  ('imports.manage',          'integrations', 'Файл импортлох, батлах, буцаах'),
  ('integrations.manage',     'integrations', 'Интеграци, API түлхүүр'),
  ('branches.manage',         'organization', 'Бүс, салбар засах'),
  ('devices.manage',          'organization', 'Касс, төхөөрөмж бүртгэх'),
  ('members.manage',          'organization', 'Хэрэглэгч урих, хасах'),
  ('roles.manage',            'organization', 'Үүрэг, эрх тохируулах'),
  ('settings.manage',         'organization', 'Байгууллагын мэдээлэл, брэнд, тохиргоо'),
  ('audit.view',              'organization', 'Аудитын бүртгэл харах');

insert into public.roles (organization_id, code, name, is_system) values
  (null, 'cashier',        'Худалдагч',          true),
  (null, 'branch_manager', 'Салбарын менежер',   true),
  (null, 'admin',          'Админ',              true),
  (null, 'executive',      'Удирдлага',          true);

insert into public.role_permissions (role_id, permission_code, limits)
select r.id, x.perm, x.limits::jsonb
from (values
  ('cashier','sales.create',null), ('cashier','sales.refund','{"max_amount":50000}'),
  ('cashier','sales.discount','{"max_pct":5}'), ('cashier','shift.manage',null), ('cashier','stock.view',null),
  ('branch_manager','dashboard.view',null), ('branch_manager','reports.view',null), ('branch_manager','sales.create',null),
  ('branch_manager','sales.refund',null), ('branch_manager','sales.void',null), ('branch_manager','sales.discount','{"max_pct":20}'),
  ('branch_manager','shift.manage',null), ('branch_manager','approvals.decide',null), ('branch_manager','stock.view',null),
  ('branch_manager','stock.adjust',null), ('branch_manager','stock.count',null), ('branch_manager','stock.settings',null),
  ('branch_manager','stock.transfer.create',null), ('branch_manager','devices.manage',null),
  ('admin','dashboard.view',null), ('admin','reports.view',null), ('admin','catalog.manage',null), ('admin','price.update',null),
  ('admin','stock.view',null), ('admin','stock.settings',null), ('admin','imports.manage',null), ('admin','integrations.manage',null),
  ('admin','branches.manage',null), ('admin','devices.manage',null), ('admin','members.manage',null), ('admin','roles.manage',null),
  ('admin','settings.manage',null), ('admin','audit.view',null),
  ('executive','dashboard.view',null), ('executive','reports.view',null), ('executive','reports.finance.view',null),
  ('executive','stock.view',null), ('executive','stock.transfer.approve',null), ('executive','approvals.decide',null),
  ('executive','audit.view',null)
) as x(role_code, perm, limits)
join public.roles r on r.organization_id is null and r.code = x.role_code;

