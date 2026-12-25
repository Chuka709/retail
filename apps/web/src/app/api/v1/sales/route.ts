import { ingestSale } from '@/features/integrations/server';

/**
 * Гадны POS → борлуулалт (1А). Authorization: Bearer rtl_…; Idempotency-Key сонголттой.
 * Тайлбар, жишээ: docs/06-pos-api.md. Хариу: 201 шинэ, 200 давхардсан (өмнөх ID), 4xx алдааны код.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  const { status, body } = await ingestSale(
    request.headers.get('authorization'),
    raw,
    request.headers.get('idempotency-key'),
  );
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
