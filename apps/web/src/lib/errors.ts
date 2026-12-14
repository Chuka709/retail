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
]);

export function errorKey(error: { hint?: string | null; code?: string | null } | null | undefined): string {
  const hint = error?.hint ?? '';
  if (KNOWN.has(hint)) return hint;
  if (error?.code === '42501') return 'auth.forbidden';
  if (error?.code === '23505') return 'org.slug_taken';
  return 'generic';
}
