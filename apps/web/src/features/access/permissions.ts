/** DB-ийн app.is_admin_permission()-тэй ижил жагсаалт: PIN-ээр нэвтэрдэг дансад олгохгүй. */
export const ADMIN_PERMISSIONS: readonly string[] = [
  'members.manage',
  'roles.manage',
  'settings.manage',
  'integrations.manage',
  'branches.manage',
  'audit.view',
];

export const MODULE_ORDER = [
  'dashboard',
  'sales',
  'approvals',
  'catalog',
  'stock',
  'reports',
  'integrations',
  'organization',
] as const;
