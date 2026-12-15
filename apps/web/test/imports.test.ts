import { readFileSync } from 'node:fs';
import { guessMapping, IMPORT_ENTITIES, missingRequired, normalizeRow } from '@retail/shared/import';
import { describe, expect, it } from 'vitest';
import { groupDecimal, money } from '@/features/imports/lib/format';
import { FileReadError, parseFile } from '@/features/imports/lib/parse-file';

const tpl = (name: string) =>
  new File([readFileSync(new URL(`../public/templates/${name}`, import.meta.url))], name);

describe('импортын загвар файлууд', () => {
  for (const entity of IMPORT_ENTITIES) {
    for (const ext of ['csv', 'xlsx']) {
      it(`${entity}.${ext}: уншигдаж, баганууд автоматаар тааран, алдаагүй хэвшинэ`, async () => {
        const sheet = await parseFile(tpl(`${entity}.${ext}`));
        expect(sheet.firstRowNo).toBe(2);
        expect(sheet.sha256).toMatch(/^[0-9a-f]{64}$/);
        const mapping = guessMapping(entity, sheet.headers);
        expect(missingRequired(entity, mapping)).toEqual([]);
        const rows = sheet.rows.map((r) => normalizeRow(entity, r, mapping));
        expect(rows).toHaveLength(3);
        for (const r of rows) expect(r?.errors).toEqual([]);
      });
    }
  }

  it('борлуулалтын загвар: огноо, төлбөр, мөнгө хэвшинэ', async () => {
    const sheet = await parseFile(tpl('sales.xlsx'));
    const r = normalizeRow('sales', sheet.rows[0] ?? [], guessMapping('sales', sheet.headers));
    expect(r?.normalized).toMatchObject({
      receipt: '1001',
      sold_at: '2026-12-14T10:15:00',
      branch: 'S01',
      sku: 'TS-001',
      qty: '1',
      price: '56000',
      discount: '5000',
      payment: 'card',
    });
  });

  it('дэмжихгүй файл, хоосон файл', async () => {
    await expect(parseFile(new File(['x'], 'a.xls'))).rejects.toBeInstanceOf(FileReadError);
    await expect(parseFile(new File(['﻿Нэр\n'], 'a.csv'))).rejects.toMatchObject({ code: 'empty' });
  });

  it('Windows-1251 CSV (хуучин Excel)', async () => {
    // «Нэр» гэдэг толгойг cp1251-ээр: Н=0xCD, э=0xFD, р=0xF0 — «ү, ө» нь cp1251-д байхгүй.
    const bytes = new Uint8Array([0xcd, 0xfd, 0xf0, 0x0a, 0xc0, 0x0a]);
    const sheet = await parseFile(new File([bytes], 'old.csv'));
    expect(sheet.headers).toEqual(['Нэр']);
  });
});

describe('харуулах формат', () => {
  it('мянгатын таслал, илүү тэг', () => {
    expect(groupDecimal('56000')).toBe('56,000');
    expect(groupDecimal('1234.500')).toBe('1,234.5');
    expect(groupDecimal('45.000')).toBe('45');
    expect(groupDecimal('-12')).toBe('−12');
    expect(money('12500.50')).toBe('12,500.50₮');
    expect(money(null)).toBe('');
  });
});
