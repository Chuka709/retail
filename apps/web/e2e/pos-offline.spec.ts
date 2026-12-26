import { expect, test } from '@playwright/test';
import { seedStore } from './support';

/**
 * 2-р шат офлайн касс: каталог татах (IndexedDB-д хадгалагдана), интернэтгүй хийсэн борлуулалтыг дараа нь
 * pos_sync_sale-ээр илгээх (идемпотент), үлдэгдлийн зөрүүний тайлан, service worker файл.
 */
test('каталог → офлайн борлуулалт синк (давхардалгүй) → зөрүүний тайлан', async ({ request }) => {
  const s = await seedStore('offline');

  const sw = await request.get('/sw.js');
  expect(sw.status()).toBe(200);
  expect(await sw.text()).toContain('cache-pos');

  const open = await s.sb.rpc('pos_open_shift', { p_device: s.deviceId, p_opening_cash: '0.00' });
  expect(open.error).toBeNull();
  const shiftId = (open.data as { id: string }).id;

  const cat = await s.sb.rpc('pos_catalog', { p_branch: s.branchId });
  expect(cat.error).toBeNull();
  expect(cat.data).toMatchObject({
    branch: { code: 'S01' },
    items: [{ variant_id: s.variantId, sku: 'TEA-100', price: 10000, barcodes: [{ code: '8650000000123' }] }],
  });

  // Үлдэгдэл 0 байхад офлайн 2 ширхэг зарсан — бараа аль хэдийн гарсан тул хүлээж авна
  const id = crypto.randomUUID();
  const sale = {
    id,
    shift_id: shiftId,
    receipt_no: `S01-K1-X${Date.now().toString(36).toUpperCase()}`,
    sold_at: new Date(Date.now() - 60_000).toISOString(),
    items: [{ variant_id: s.variantId, unit_id: null, qty: '2', unit_price: '10000.00', discount_amount: '0.00' }],
    payments: [{ method: 'cash', amount: '20000.00', tendered: '20000.00' }],
  };
  const first = await s.sb.rpc('pos_sync_sale', { p: sale });
  expect(first.error).toBeNull();
  expect(first.data).toMatchObject({ total: 20000, negative: [{ variant_id: s.variantId, qty: -2 }] });

  // Интернэт тасарч хариу ирээгүй тул дахин илгээсэн — давхардахгүй
  const again = await s.sb.rpc('pos_sync_sale', { p: sale });
  expect(again.data).toMatchObject({ duplicate: true });

  const report = await s.sb.rpc('pos_offline_report', { p_org: s.orgId });
  expect(report.error).toBeNull();
  expect(report.data).toMatchObject({
    sales: [{ count: 1, total: 20000 }],
    negative: [{ sku: 'TEA-100', qty: -2 }],
  });

  // Z-тайланд офлайн борлуулалт орно
  const z = await s.sb.rpc('pos_close_shift', { p_shift: shiftId, p_counted_cash: '20000.00' });
  expect(z.data).toMatchObject({ receipts: 1, expected_cash: 20000, cash_difference: 0 });
});
