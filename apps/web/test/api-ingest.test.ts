import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const rpc = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ rpc }) }));

const { ingestSale } = await import('@/features/integrations/server/ingest');
const KEY = `rtl_${'a'.repeat(48)}`;

describe('ingestSale (/api/v1/sales)', () => {
  it('rejects missing or malformed keys before touching the DB', async () => {
    expect((await ingestSale(null, '{}', null)).status).toBe(401);
    expect((await ingestSale('Bearer nope', '{}', null)).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects bad JSON and arrays', async () => {
    expect((await ingestSale(`Bearer ${KEY}`, '{', null)).status).toBe(400);
    expect((await ingestSale(`Bearer ${KEY}`, '[]', null)).status).toBe(400);
  });

  it('sends only the sha256 of the key and uses Idempotency-Key as external_id', async () => {
    rpc.mockResolvedValueOnce({ data: { id: 'x', duplicate: false, total: 10 }, error: null });
    const res = await ingestSale(`Bearer ${KEY}`, '{"branch_code":"S01","items":[]}', 'POS-1');
    expect(res.status).toBe(201);
    const [fn, args] = rpc.mock.calls[0] ?? [];
    expect(fn).toBe('api_ingest_sale');
    expect(args.p_key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(args.p_key_hash).not.toContain('aaaa');
    expect(args.p.external_id).toBe('POS-1');
  });

  it('maps DB hints to HTTP statuses', async () => {
    rpc.mockResolvedValueOnce({ data: { id: 'x', duplicate: true }, error: null });
    expect((await ingestSale(`Bearer ${KEY}`, '{"external_id":"A"}', null)).status).toBe(200);
    rpc.mockResolvedValueOnce({ data: null, error: { hint: 'api.key_invalid', code: '28000', message: 'x' } });
    expect((await ingestSale(`Bearer ${KEY}`, '{"external_id":"A"}', null)).status).toBe(401);
    rpc.mockResolvedValueOnce({ data: null, error: { hint: 'sale.return_exceeds', code: 'P0001', message: 'x' } });
    expect((await ingestSale(`Bearer ${KEY}`, '{"external_id":"A"}', null)).status).toBe(409);
    rpc.mockResolvedValueOnce({ data: null, error: { hint: 'api.rate_limited', code: 'P0001', message: 'x' } });
    expect((await ingestSale(`Bearer ${KEY}`, '{"external_id":"A"}', null)).status).toBe(429);
    rpc.mockResolvedValueOnce({ data: null, error: { hint: '', code: 'XX000', message: 'secret detail' } });
    const err = await ingestSale(`Bearer ${KEY}`, '{"external_id":"A"}', null);
    expect(err.status).toBe(500);
    expect(err.body.message).toBeUndefined();
  });
});
