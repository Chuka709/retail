import { expect, test } from '@playwright/test';
import { admin, seedStore } from './support';

const sale = (externalId: string) => ({
  external_id: externalId,
  branch_code: 'S01',
  items: [{ barcode: '8650000000123', qty: '2', unit_price: '10000' }],
});

/** 1.9: гадны POS → POST /api/v1/sales (түлхүүр, идемпотент, алдааны код, хүсэлтийн хязгаар). */
test('API түлхүүр → борлуулалт 201 → давхардал 200 → 401/400 → хязгаар 429', async ({ request }) => {
  const s = await seedStore('api');
  const created = await s.sb.rpc('create_api_key', { p_org: s.orgId, p: { name: 'Гадны POS' } });
  expect(created.error).toBeNull();
  const key = (created.data as { key: string }).key;
  const auth = { authorization: `Bearer ${key}` };

  expect((await request.post('/api/v1/sales', { data: sale('X-1') })).status()).toBe(401);
  expect(
    (
      await request.post('/api/v1/sales', {
        headers: { authorization: `Bearer rtl_${'0'.repeat(48)}` },
        data: sale('X-1'),
      })
    ).status(),
  ).toBe(401);
  expect(
    (
      await request.post('/api/v1/sales', { headers: { ...auth, 'content-type': 'application/json' }, data: '{' })
    ).status(),
  ).toBe(400);

  const first = await request.post('/api/v1/sales', { headers: auth, data: sale('X-1') });
  expect(first.status()).toBe(201);
  expect(await first.json()).toMatchObject({ duplicate: false, total: 20000 });

  const dup = await request.post('/api/v1/sales', { headers: auth, data: sale('X-1') });
  expect(dup.status()).toBe(200);
  expect(await dup.json()).toMatchObject({ duplicate: true });

  const bad = await request.post('/api/v1/sales', {
    headers: auth,
    data: { ...sale('X-2'), items: [{ sku: 'NOPE', qty: '1', unit_price: '1' }] },
  });
  expect(bad.status()).toBe(422);
  expect(await bad.json()).toMatchObject({ error: 'sale.item_not_found' });

  // Хязгаарыг 0 болгоход дараагийн хүсэлт 429 (минутын хил давахаас үл хамаарна)
  await admin
    .from('organizations')
    .update({ settings: { api_rate_per_minute: 0 } })
    .eq('id', s.orgId);
  const limited = await request.post('/api/v1/sales', { headers: auth, data: sale('X-3') });
  expect(limited.status()).toBe(429);
  expect(await limited.json()).toMatchObject({ error: 'api.rate_limited' });

  const revoked = await s.sb.rpc('revoke_api_key', { p_key_id: (created.data as { id: string }).id });
  expect(revoked.error).toBeNull();
  await admin.from('organizations').update({ settings: {} }).eq('id', s.orgId);
  expect((await request.post('/api/v1/sales', { headers: auth, data: sale('X-4') })).status()).toBe(401);
});
