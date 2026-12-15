import { describe, expect, it } from 'vitest';
import {
  guessMapping,
  mappingByName,
  missingRequired,
  normalizeRow,
  parseDecimal,
  parseLocalDateTime,
} from '../src/import';

describe('parseDecimal', () => {
  it('мянгатын таслал, валютын тэмдэг, хоосон зайг арилгана', () => {
    expect(parseDecimal('56,000', 2)).toEqual({ ok: true, value: '56000' });
    expect(parseDecimal('1,234.50', 2)).toEqual({ ok: true, value: '1234.5' });
    expect(parseDecimal('2 500 ₮', 2)).toEqual({ ok: true, value: '2500' });
    expect(parseDecimal('2500 төг', 2)).toEqual({ ok: true, value: '2500' });
    expect(parseDecimal('', 2)).toEqual({ ok: true, value: null });
  });
  it('буруу хэлбэрийг хүлээж авахгүй', () => {
    expect(parseDecimal('12.500₮', 2)).toEqual({ ok: false });
    expect(parseDecimal('12,50', 2)).toEqual({ ok: false });
    expect(parseDecimal('-5', 2)).toEqual({ ok: false });
    expect(parseDecimal('abc', 2)).toEqual({ ok: false });
    expect(parseDecimal('1.2345', 3)).toEqual({ ok: false });
  });
  it('Excel-ийн тоо', () => {
    expect(parseDecimal(2500, 2)).toEqual({ ok: true, value: '2500' });
    expect(parseDecimal(1234.5600000001, 2)).toEqual({ ok: true, value: '1234.56' });
    expect(parseDecimal(0.5, 3)).toEqual({ ok: true, value: '0.5' });
  });
});

describe('parseLocalDateTime', () => {
  it('түгээмэл хэлбэрүүд', () => {
    expect(parseLocalDateTime('2026-12-10 10:15')).toEqual({ ok: true, value: '2026-12-10T10:15:00' });
    expect(parseLocalDateTime('2026/12/10')).toEqual({ ok: true, value: '2026-12-10T12:00:00' });
    expect(parseLocalDateTime('10.12.2026 09:05:30')).toEqual({ ok: true, value: '2026-12-10T09:05:30' });
    expect(parseLocalDateTime(new Date(Date.UTC(2026, 11, 10, 10, 15)))).toEqual({
      ok: true,
      value: '2026-12-10T10:15:00',
    });
    expect(parseLocalDateTime(46366.5)).toEqual({ ok: true, value: '2026-12-10T12:00:00' });
  });
  it('байхгүй огноог хүлээж авахгүй', () => {
    expect(parseLocalDateTime('2026-02-30')).toEqual({ ok: false });
    expect(parseLocalDateTime('12/10/2026')).toEqual({ ok: false });
    expect(parseLocalDateTime('өчигдөр')).toEqual({ ok: false });
  });
});

describe('guessMapping', () => {
  it('монгол, англи толгойг таньна', () => {
    const m = guessMapping('products', ['Барааны нэр', 'Код', 'Бар код', 'Үнэ', 'Ангилал', 'VAT']);
    expect(m).toEqual({ name: 0, sku: 1, barcode: 2, price: 3, category: 4, vat: 5 });
    const s = guessMapping('sales', ['Receipt No', 'Date', 'Store', 'SKU', 'Qty', 'Unit price', 'Payment']);
    expect(s).toEqual({ receipt: 0, sold_at: 1, branch: 2, sku: 3, qty: 4, price: 5, payment: 6 });
  });
  it('өмнөх тааруулгыг давуу үзнэ', () => {
    const headers = ['Нэр', 'Манай код', 'Үнэ'];
    const m = guessMapping('products', headers, { sku: 'Манай код' });
    expect(m.sku).toBe(1);
    expect(mappingByName(m, headers)).toEqual({ name: 'Нэр', sku: 'Манай код', price: 'Үнэ' });
  });
  it('заавал байх багана', () => {
    expect(missingRequired('sales', { receipt: 0, sold_at: 1, branch: 2, qty: 3, price: 4 })).toEqual(['sku']);
    expect(missingRequired('products', { name: 0 })).toEqual([]);
  });
});

describe('normalizeRow', () => {
  it('бараа', () => {
    const r = normalizeRow('products', ['Ногоон цай', ' tea-1 ', 8650001234567, '2,500', 'Тийм'], {
      name: 0,
      sku: 1,
      barcode: 2,
      price: 3,
      vat: 4,
    });
    expect(r?.normalized).toEqual({
      name: 'Ногоон цай',
      sku: 'TEA-1',
      barcode: '8650001234567',
      price: '2500',
      vat: 'standard',
    });
    expect(r?.errors).toEqual([]);
  });
  it('алдааны утгыг хадгална', () => {
    const r = normalizeRow('products', ['Сүү', '12.500₮'], { name: 0, price: 1 });
    expect(r?.errors).toEqual([{ field: 'price', code: 'bad_money', value: '12.500₮' }]);
  });
  it('хоосон мөрийг алгасна', () => {
    expect(normalizeRow('products', ['', null, '  '], { name: 0, sku: 1, price: 2 })).toBeNull();
  });
  it('борлуулалт: заавал талбар, төлбөр, тэг тоо', () => {
    const m = { receipt: 0, sold_at: 1, branch: 2, sku: 3, qty: 4, price: 5, payment: 6 };
    const ok = normalizeRow('sales', [1001, '2026-12-10 10:15', 'S01', 'TEA1', '2', '2500', 'Бэлэн'], m);
    expect(ok?.normalized).toEqual({
      receipt: '1001',
      sold_at: '2026-12-10T10:15:00',
      branch: 'S01',
      sku: 'TEA1',
      qty: '2',
      price: '2500',
      payment: 'cash',
    });
    const bad = normalizeRow('sales', ['R1', '', 'S01', '', '0', '2500', 'Зээл'], m);
    expect(bad?.errors.map((e) => `${e.field}:${e.code}`)).toEqual([
      'payment:bad_payment',
      'sku:required',
      'sold_at:required',
      'qty:bad_qty',
    ]);
  });
});
