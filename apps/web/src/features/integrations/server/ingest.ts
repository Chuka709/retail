import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Гадны POS-ын борлуулалт (1А, 01 §1.5): /api/v1/sales → api_ingest_sale.
 * Түлхүүрийг DB рүү илгээхгүй, зөвхөн sha256 (hex). Бизнесийн дүрэм бүгд RPC дотор.
 * Хариу: HTTP статус + JSON (алдааны тогтвортой код, хувийн мэдээлэлгүй).
 */
export type IngestResult = { status: number; body: Record<string, unknown> };

const MAX_BODY = 256 * 1024;
const KEY = /^rtl_[0-9a-f]{48}$/;

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** DB-ийн hint → HTTP статус. Жагсаалтад байхгүй бол 422 (өгөгдлийн алдаа) эсвэл 500. */
const STATUS: Record<string, number> = {
  'api.key_invalid': 401,
  'api.scope': 403,
  'api.branch_forbidden': 403,
  'api.rate_limited': 429,
  'api.bad_external_id': 422,
  'api.bad_kind': 422,
  'api.bad_branch': 422,
  'api.bad_line': 422,
  'sale.empty': 422,
  'sale.item_not_found': 422,
  'sale.payment_mismatch': 422,
  'sale.stock_insufficient': 409,
  'sale.return_exceeds': 409,
  'sale.return_bad_original': 422,
  'sale.bad_tax_rate': 500,
  'org.inactive': 403,
};

export async function ingestSale(
  authorization: string | null,
  raw: string,
  idempotencyKey: string | null,
): Promise<IngestResult> {
  const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? '';
  if (!KEY.test(token)) return { status: 401, body: { error: 'api.key_invalid' } };
  if (raw.length > MAX_BODY) return { status: 413, body: { error: 'api.too_large' } };

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: 'api.bad_json' } };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return { status: 400, body: { error: 'api.bad_json' } };
  const body = payload as Record<string, unknown>;
  // Idempotency-Key толгойг external_id болгон ашиглаж болно (хоёулаа байвал body давуу).
  if (body.external_id == null && idempotencyKey) body.external_id = idempotencyKey.slice(0, 100);

  const admin = createAdminClient();
  if (!admin) return { status: 503, body: { error: 'api.unavailable' } };

  const { data, error } = await admin.rpc('api_ingest_sale', { p_key_hash: await sha256Hex(token), p: body });
  if (error) {
    const hint = error.hint ?? '';
    const status = STATUS[hint] ?? (error.code === '22P02' || error.code === '22023' ? 422 : 500);
    // Алдааны мессежид мөрийн дугаар л ордог; хувийн мэдээлэл агуулахгүй.
    return { status, body: { error: hint || 'api.error', message: status === 500 ? undefined : error.message } };
  }
  const result = data as { id: string; duplicate: boolean; total?: number };
  return { status: result.duplicate ? 200 : 201, body: result };
}
