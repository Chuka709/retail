import { describe, expect, it } from 'vitest';
import {
  brandSchema,
  categorySchema,
  issuesByPath,
  productSchema,
  splitBarcodes,
  toUpsertPayload,
} from '../src/schemas/catalog';

const UNIT = '0190a1b2-0000-7000-8000-000000000001';
const BOX = '0190a1b2-0000-7000-8000-000000000002';

const base = {
  name: '  Цамц  ',
  baseUnitId: UNIT,
  variants: [{ sku: 'ts-01', barcodes: '4865000000017, 4865000000024', price: '12,500' }],
};

describe('splitBarcodes', () => {
  it('зай, таслал, мөрөөр салгаж давхардлыг хасна', () => {
    expect(splitBarcodes(' 1234 , 5678\n1234;9999 ')).toEqual(['1234', '5678', '9999']);
    expect(splitBarcodes('')).toEqual([]);
  });
});

describe('productSchema', () => {
  it('энгийн бараа: нэр тайрч, SKU томоор, үнэ numeric мөр', () => {
    const p = productSchema.parse(base);
    expect(p.name).toBe('Цамц');
    expect(p.kind).toBe('goods');
    expect(p.variants[0]?.sku).toBe('TS-01');
    expect(p.variants[0]?.barcodes).toEqual(['4865000000017', '4865000000024']);
    expect(p.variants[0]?.price).toBe('12500.00');
  });

  it('үнэ хоосон бол тавихгүй, буруу бол алдаа', () => {
    expect(productSchema.parse({ ...base, variants: [{ sku: '', price: '' }] }).variants[0]?.price).toBeUndefined();
    const r = productSchema.safeParse({ ...base, variants: [{ sku: '', price: '12.345' }] });
    expect(r.success).toBe(false);
    if (!r.success) expect(issuesByPath(r.error)['variants.0.price']).toEqual(['errors.catalog.bad_price']);
    expect(productSchema.safeParse({ ...base, variants: [{ sku: '', price: '-5' }] }).success).toBe(false);
  });

  it('SKU, бар кодын хэлбэр', () => {
    expect(productSchema.safeParse({ ...base, variants: [{ sku: 'цамц' }] }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, variants: [{ sku: '', barcodes: '12' }] }).success).toBe(false);
  });

  it('нэг бараан дотор давхардсан SKU, бар код', () => {
    const r = productSchema.safeParse({
      ...base,
      variants: [
        { sku: 'A1', barcodes: '11112222' },
        { sku: 'a1', barcodes: '11112222' },
      ],
    });
    expect(r.success).toBe(false);
    if (!r.success) {
      const by = issuesByPath(r.error);
      expect(by['variants.1.sku']).toEqual(['errors.catalog.sku_taken']);
      expect(by['variants.1.barcodes']).toEqual(['errors.catalog.barcode_taken']);
    }
  });

  it('савлагаа: үндсэн нэгжтэй давхцахгүй, хүчин зүйл эерэг', () => {
    expect(productSchema.parse({ ...base, packs: [{ unitId: BOX, factor: '24' }] }).packs).toEqual([
      { unitId: BOX, factor: 24 },
    ]);
    expect(productSchema.safeParse({ ...base, packs: [{ unitId: UNIT, factor: 2 }] }).success).toBe(false);
    expect(productSchema.safeParse({ ...base, packs: [{ unitId: BOX, factor: 0 }] }).success).toBe(false);
  });

  it('хувилбаргүй бараа болохгүй', () => {
    expect(productSchema.safeParse({ ...base, variants: [] }).success).toBe(false);
  });
});

describe('toUpsertPayload', () => {
  it('үнийн эрхгүй бол үнэ илгээхгүй; үйлчилгээнд үлдэгдэл хөтлөхгүй', () => {
    const p = productSchema.parse({ ...base, kind: 'service', trackStock: true });
    const withPrice = toUpsertPayload(p, true);
    expect(withPrice.variants[0]).toMatchObject({ sku: 'TS-01', price: '12500.00' });
    expect(withPrice.track_stock).toBe(false);
    expect(toUpsertPayload(p, false).variants[0]).not.toHaveProperty('price');
  });
});

describe('ангилал, брэнд', () => {
  it('нэр хоосон байж болохгүй', () => {
    expect(categorySchema.safeParse({ name: ' ' }).success).toBe(false);
    expect(categorySchema.parse({ name: 'Хувцас', parentId: '' })).toEqual({ name: 'Хувцас', parentId: undefined });
    expect(brandSchema.parse({ name: ' Gobi ' }).name).toBe('Gobi');
  });
});
