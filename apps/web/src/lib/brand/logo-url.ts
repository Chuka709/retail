import { env } from '@/lib/env';

export const BRANDING_BUCKET = 'public-branding';

/** public-branding bucket-ийн нийтийн URL. Замыг зөвхөн `{orgId}/…` хэлбэрээр DB зөвшөөрнө. */
export function logoUrl(path: string | null | undefined): string | null {
  if (!path || path.includes('..')) return null;
  return `${env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BRANDING_BUCKET}/${path}`;
}
