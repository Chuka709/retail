import 'server-only';
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/lib/env';

/**
 * Нууц (secret / service_role) түлхүүртэй клиент — RLS-ийг тойрдог тул ЗӨВХӨН ажилтны PIN нэвтрэлтэд
 * (features/auth/server/pin-actions.ts). Түлхүүр нь серверийн env `SUPABASE_SECRET_KEY` (NEXT_PUBLIC_ биш),
 * 'server-only' тул клиентийн bundle-д орвол build унана. check-boundaries.mjs энэ файлаас өөр газар
 * түлхүүрийг уншихыг хориглоно. Тохируулаагүй бол null (PIN нэвтрэлт «түр боломжгүй» гэнэ).
 */
export function createAdminClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  return createSupabaseClient(env.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** IP-г хадгалахгүй: түлхүүртэй HMAC-SHA256 (hex). */
export async function hmacHex(value: string): Promise<string | null> {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(value)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}
