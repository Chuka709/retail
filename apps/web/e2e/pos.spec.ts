import { expect, test } from '@playwright/test';
import { seedStore } from './support';

/**
 * 1.8 Касс: хөтөч дээрх товч бүр яг эдгээр RPC-г дууддаг (features/pos). Хуудсыг cookie-тай авч
 * сервер талын төлөвийг (ээлж нээлттэй эсэх), RPC-ээр бизнесийн урсгалыг шалгана.
 */
test('ээлж → бар кодоор борлуулалт → баримт → буцаалт → ээлж хаах (Z)', async ({ request }) => {
  const s = await seedStore('pos');
  const headers = { cookie: s.cookie() };

  let html = await (await request.get(`/${s.slug}/pos`, { headers })).text();
  expect(html).toContain('Ээлж нээх');

  const open = await s.sb.rpc('pos_open_shift', { p_device: s.deviceId, p_opening_cash: '50000.00' });
  expect(open.error).toBeNull();
  const shiftId = (open.data as { id: string }).id;

  html = await (await request.get(`/${s.slug}/pos`, { headers })).text();
  expect(html).not.toContain('Кассанд байгаа бэлэн мөнгө');

  const hit = await s.sb.rpc('pos_lookup', { p_branch: s.branchId, p_code: '8650000000123' });
  expect(hit.error).toBeNull();
  expect(hit.data).toMatchObject({ variant_id: s.variantId, sku: 'TEA-100', price: 10000 });

  const before = await s.sb.rpc('dashboard_version', { p_org: s.orgId });
  const saleId = crypto.randomUUID();
  const sale = await s.sb.rpc('pos_checkout', {
    p: {
      id: saleId,
      shift_id: shiftId,
      items: [{ variant_id: s.variantId, qty: '3', unit_price: '10000.00', discount_amount: '0.00' }],
      payments: [{ method: 'cash', amount: '30000.00', tendered: '50000.00' }],
    },
  });
  expect(sale.error).toBeNull();
  expect(sale.data).toMatchObject({ receipt_no: 'S01-K1-000001', total: 30000 });
  // Самбар 4 сек тутам энэ хувилбарыг шалгаж, өөрчлөгдвөл шинэчилнэ
  const after = await s.sb.rpc('dashboard_version', { p_org: s.orgId });
  expect(after.data).not.toBe(before.data);

  // Сүлжээ тасраад дахин дарвал шинэ баримт үүсэхгүй
  const again = await s.sb.rpc('pos_checkout', { p: { id: saleId, shift_id: shiftId, items: [], payments: [] } });
  expect(again.data).toMatchObject({ duplicate: true, receipt_no: 'S01-K1-000001' });

  const receipt = await s.sb.rpc('pos_receipt', { p_org: s.orgId, p: { receipt_no: 's01-k1-000001' } });
  expect(receipt.error).toBeNull();
  expect(receipt.data).toMatchObject({ kind: 'sale', total: 30000, items: [{ qty: 3, returned_qty: 0 }] });

  const ret = await s.sb.rpc('pos_checkout', {
    p: {
      id: crypto.randomUUID(),
      shift_id: shiftId,
      kind: 'return',
      original_sale_id: saleId,
      items: [{ variant_id: s.variantId, qty: '1', unit_price: '10000.00', discount_amount: '0.00' }],
      payments: [{ method: 'cash', amount: '10000.00' }],
    },
  });
  expect(ret.error).toBeNull();
  expect(ret.data).toMatchObject({ receipt_no: 'S01-K1-000002' });

  const over = await s.sb.rpc('pos_checkout', {
    p: {
      id: crypto.randomUUID(),
      shift_id: shiftId,
      kind: 'return',
      original_sale_id: saleId,
      items: [{ variant_id: s.variantId, qty: '3', unit_price: '10000.00', discount_amount: '0.00' }],
      payments: [{ method: 'cash', amount: '30000.00' }],
    },
  });
  expect(over.error?.hint).toBe('sale.return_exceeds');

  const z = await s.sb.rpc('pos_close_shift', { p_shift: shiftId, p_counted_cash: '70000.00' });
  expect(z.error).toBeNull();
  // 50,000 + 30,000 − 10,000 = 70,000; зөрүү 0
  expect(z.data).toMatchObject({ status: 'closed', receipts: 1, returns: 1, expected_cash: 70000, cash_difference: 0 });

  html = await (await request.get(`/${s.slug}/pos`, { headers })).text();
  expect(html).toContain('Ээлж нээх');

  const closed = await s.sb.rpc('pos_checkout', {
    p: {
      id: crypto.randomUUID(),
      shift_id: shiftId,
      items: [{ variant_id: s.variantId, qty: '1', unit_price: '10000.00' }],
      payments: [{ method: 'cash', amount: '10000.00' }],
    },
  });
  expect(closed.error?.hint).toBe('pos.shift_closed');
});
