import { describe, expect, it } from 'vitest';
import { initialValues, normalizeEdited } from '../src/features/imports/lib/fix';

describe('normalizeEdited', () => {
  it('засварласан бараа мөрийг файлынхтай ижлээр хэвшүүлнэ', () => {
    const r = normalizeEdited('products', { name: ' Сүү 1л ', sku: 'mlk-1', price: '3,500', vat: '10%', unit: 'ш' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.normalized.name).toBe('Сүү 1л');
      expect(r.normalized.sku).toBe('MLK-1');
      expect(r.normalized.price).toBe('3500');
      expect(r.normalized.vat).toBe('standard');
    }
  });

  it('буруу утгад талбарын алдаа буцаана', () => {
    const r = normalizeEdited('stock', { branch: 'S01', sku: 'A1', qty: '-3' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.field === 'qty')).toBe(true);
  });
});

describe('initialValues', () => {
  it('файлын текстийг, сонголттой талбарт кодыг авна', () => {
    const v = initialValues(
      'sales',
      { receipt: 'R1', sold_at: '2026.12.15 10:00', payment: 'Карт', price: '1,000' },
      { receipt: 'R1', sold_at: '2026-12-15T10:00:00+08:00', payment: 'card', price: '1000' },
    );
    expect(v.payment).toBe('card');
    expect(v.sold_at).toBe('2026-12-15 10:00');
    expect(v.price).toBe('1,000');
  });
});
