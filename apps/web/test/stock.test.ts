import { describe, expect, it } from 'vitest';
import { addDays, parseStockParams, stockQuery } from '@/features/stock/lib/params';
import { formatQty, fromMilli, milli, normalizeQty, plainQty, QTY_RE, signedQty } from '@/features/stock/lib/qty';

describe('stock qty', () => {
  it('мянгатын таслалтай, илүү тэгийг хасна', () => {
    expect(formatQty('56000.000')).toBe('56,000');
    expect(formatQty('1234.500')).toBe('1,234.5');
    expect(formatQty(12)).toBe('12');
    expect(formatQty('-3.000')).toBe('−3');
    expect(formatQty(null)).toBe('');
  });
  it('float алдаагүй тооцно (×1000 BigInt)', () => {
    expect(milli('0.1') + milli('0.2')).toBe(milli('0.3'));
    expect(fromMilli(milli('17.000') - milli('2.5'))).toBe('14.5');
    expect(fromMilli(milli('-1.25'))).toBe('-1.25');
  });
  it('тэмдэгтэй зөрүү', () => {
    expect(signedQty('5.000')).toBe('+5');
    expect(signedQty('-2.000')).toBe('−2');
    expect(signedQty('0')).toBe('0');
  });
  it('оруулсан тоог шалгана', () => {
    expect(QTY_RE.test(normalizeQty('1,5'))).toBe(true);
    expect(QTY_RE.test(normalizeQty('12'))).toBe(true);
    expect(QTY_RE.test(normalizeQty('1.2345'))).toBe(false);
    expect(QTY_RE.test(normalizeQty('-1'))).toBe(false);
    expect(plainQty('5.000')).toBe('5');
    expect(plainQty(null)).toBe('');
  });
});

describe('stock params', () => {
  const get = (o: Record<string, string>) => (k: string) => o[k];
  it('танихгүй салбар, төлөв, огноог хаяна', () => {
    const s = parseStockParams(get({ branch: 'x', status: 'bad', as_of: '2026-1-1', page: '0' }), ['b1', 'b2']);
    expect(s).toEqual({ branchId: 'b1', q: '', status: 'all', asOf: undefined, page: 1 });
  });
  it('URL ↔ төлөв', () => {
    const s = parseStockParams(get({ branch: 'b2', status: 'low', as_of: '2026-12-01', q: 'цай', page: '2' }), [
      'b1',
      'b2',
    ]);
    expect(stockQuery(s)).toBe('?branch=b2&q=%D1%86%D0%B0%D0%B9&status=low&as_of=2026-12-01&page=2');
  });
  it('өдөр нэмэх', () => {
    expect(addDays('2026-12-15', -366)).toBe('2025-12-14');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
