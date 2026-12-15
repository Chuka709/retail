/**
 * RPC-ийн алдааг тогтвортой i18n түлхүүр болгох (04 §11). DB-ийн монгол текстийг шууд харуулахгүй.
 * Supabase PostgrestError: { code, message, hint, details }.
 */
const KNOWN = new Set([
  'auth.required',
  'auth.forbidden',
  'org.slug_taken',
  'org.too_many_pending',
  'org.not_editable',
  'onboarding.bad_step',
  'brand.bad_color',
  'brand.bad_palette',
  'brand.bad_logo_path',
  'staff.bad_name',
  'staff.bad_username',
  'staff.weak_pin',
  'staff.bad_role',
  'staff.bad_branch',
  'staff.username_taken',
  'roles.bad_member',
  'roles.self_change',
  'roles.bad_role',
  'roles.bad_scope',
  'roles.bad_until',
  'roles.staff_admin',
  'roles.exceeds_own',
  'roles.duplicate',
  'roles.last_admin',
  'roles.bad_name',
  'roles.bad_permission',
  'roles.empty',
  'roles.name_taken',
  'roles.system_locked',
  'roles.in_use',
  'catalog.bad_name',
  'catalog.category_cycle',
  'catalog.category_depth',
  'catalog.bad_price',
  'catalog.bad_variant',
  'catalog.bad_branch',
  'catalog.price_forbidden',
  'catalog.bad_kind',
  'catalog.bad_unit',
  'catalog.bad_category',
  'catalog.bad_brand',
  'catalog.bad_variants',
  'catalog.not_found',
  'catalog.bad_sku',
  'catalog.bad_barcode',
  'catalog.barcode_taken',
  'catalog.sku_taken',
  'catalog.bad_value',
]);

export function errorKey(error: { hint?: string | null; code?: string | null } | null | undefined): string {
  const hint = error?.hint ?? '';
  if (KNOWN.has(hint)) return hint;
  if (error?.code === '42501') return 'auth.forbidden';
  if (error?.code === '23505') return 'org.slug_taken';
  return 'generic';
}
