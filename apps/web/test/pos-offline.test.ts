import { describe, expect, it } from 'vitest';
import {
  type Catalog,
  findInCatalog,
  isNetworkError,
  offlineReceipt,
  offlineReceiptNo,
  type QueuedSale,
  searchCatalog,
} from '@/features/pos/lib/offline';

const catalog: Catalog = {
  branch_id: 'b1',
  at: '2026-12-26T00:00:00Z',
  org: { name: 'Дэлгүүр', legal_name: 'Дэлгүүр ХХК', registry_no: '1234567' },
  branch: { code: 'S01', name: 'Төв', address: null, phone: null },
  items: [
    {
      variant_id: 'v1',
      sku: 'MILK-1',
      label: 'Сүү 1л',
      price: 3500,
      barcodes: [
        { code: '8650000000123', unit_id: null, factor: 1 },
        { code: '8650000000999', unit_id: 'u-box', factor: 12 },
      ],
    },
    { variant_id: 'v2', sku: 'BREAD', label: 'Талх', price: '2000.00', barcodes: [] },
  ],
};

describe('офлайн каталог', () => {
  it('бар код, нэгжийн хувиргалт', () => {
    expect(findInCatalog(catalog, '8650000000123')?.item.variant_id).toBe('v1');
    const box = findInCatalog(catalog, ' 8650000000999 ');
    expect(box?.unitId).toBe('u-box');
    expect(box?.factor).toBe(12);
  });
  it('SKU том жижиг үсэг ялгахгүй, олдохгүй бол null', () => {
    expect(findInCatalog(catalog, 'bread')?.item.variant_id).toBe('v2');
    expect(findInCatalog(catalog, 'nope')).toBeNull();
  });
  it('нэрээр хайх 2+ тэмдэгтээс', () => {
    expect(searchCatalog(catalog, 'т')).toEqual([]);
    expect(searchCatalog(catalog, 'тал').map((i) => i.sku)).toEqual(['BREAD']);
  });
});

describe('офлайн баримт', () => {
  it('дугаар серверийн загварт тохирно (^[A-Z0-9][A-Z0-9-]{2,39}$)', () => {
    const no = offlineReceiptNo('s01', 'k1', Date.UTC(2026, 11, 26));
    expect(no).toMatch(/^S01-K1-X[A-Z0-9]+$/);
    expect(no).toMatch(/^[A-Z0-9][A-Z0-9-]{2,39}$/);
  });
  it('дүн бүхэл мөнгөөр, НӨАТ-гүй', () => {
    const sale: QueuedSale = {
      id: 's1',
      org_id: 'o1',
      branch_id: 'b1',
      shift_id: 'sh1',
      receipt_no: 'S01-K1-XABC',
      sold_at: '2026-12-26T01:00:00Z',
      items: [
        { variant_id: 'v1', unit_id: null, qty: '3', unit_price: '3500.00', discount_amount: '500.00' },
        { variant_id: 'v2', unit_id: null, qty: '1', unit_price: '2000.00', discount_amount: '0.00' },
      ],
      payments: [{ method: 'cash', amount: '12000.00', tendered: '20000.00' }],
    };
    const r = offlineReceipt(sale, catalog, 'K1', new Map([['v1', { label: 'Сүү 1л', sku: 'MILK-1' }]]));
    expect(r.offline).toBe(true);
    expect(r.total).toBe('12000.00');
    expect(r.subtotal).toBe('12500.00');
    expect(r.discount_total).toBe('500.00');
    expect(r.items[0]?.line_total).toBe('10000.00');
    expect(r.items[0]?.name).toBe('Сүү 1л');
  });
});

describe('сүлжээний алдаа', () => {
  it('fetch бүтэлгүйтэл ба серверийн татгалзлыг ялгана', () => {
    expect(isNetworkError({ message: 'TypeError: Failed to fetch' })).toBe(true);
    expect(isNetworkError({ message: 'Load failed', code: '' })).toBe(true);
    expect(isNetworkError({ message: 'Хөнгөлөлт эрхийн хязгаараас их', code: 'P0001' })).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});
