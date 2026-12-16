import { describe, expect, it } from 'vitest';
import { type CsvLabels, dashboardCsv } from '@/features/dashboard/lib/csv';
import { avgMinor, deltaPct, marginPct, money, moneyShort, toMinorJson } from '@/features/dashboard/lib/format';
import { dashQuery, daysBetween, parseDashParams, rpcArgs } from '@/features/dashboard/lib/params';
import type { DashboardData } from '@/features/dashboard/lib/types';

const B1 = '11111111-1111-1111-1111-111111111111';
const get = (o: Record<string, string>) => (k: string) => o[k];

describe('dashboard params', () => {
  it('анхдагч нь өнөөдөр, бүх салбар', () => {
    expect(parseDashParams(get({}), [B1])).toEqual({ preset: 'today', from: '', to: '', branchId: '' });
  });
  it('бэлэн муж, зөвшөөрөгдсөн салбар', () => {
    expect(parseDashParams(get({ range: '30d', branch: B1 }), [B1])).toEqual({
      preset: '30d',
      from: '',
      to: '',
      branchId: B1,
    });
    expect(parseDashParams(get({ range: 'forever', branch: 'x' }), [B1]).preset).toBe('today');
    expect(parseDashParams(get({ branch: 'x' }), [B1]).branchId).toBe('');
  });
  it('гараар огноо: буруу огноо, урвуу дараалал, 1 жилээс урт', () => {
    expect(parseDashParams(get({ range: 'custom', from: '2026-12-10', to: '2026-12-01' }), [])).toMatchObject({
      preset: 'custom',
      from: '2026-12-01',
      to: '2026-12-10',
    });
    expect(parseDashParams(get({ range: 'custom', from: '2026-02-30', to: '2026-03-01' }), []).preset).toBe('today');
    expect(parseDashParams(get({ range: 'custom', from: '2024-01-01', to: '2026-01-01' }), []).preset).toBe('today');
    expect(daysBetween('2026-01-01', '2026-12-31')).toBe(365);
  });
  it('URL ↔ RPC', () => {
    expect(dashQuery({ preset: 'today', branchId: '' })).toBe('');
    expect(dashQuery({ preset: 'custom', from: '2026-12-01', to: '2026-12-10', branchId: B1 })).toBe(
      `?range=custom&from=2026-12-01&to=2026-12-10&branch=${B1}`,
    );
    expect(rpcArgs({ preset: '7d', from: '', to: '', branchId: '' })).toEqual({ preset: '7d' });
    expect(rpcArgs({ preset: 'custom', from: '2026-12-01', to: '2026-12-10', branchId: B1 })).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
      branch_id: B1,
    });
  });
});

describe('dashboard format', () => {
  it('мөнгө мянгатын таслалтай, float алдаагүй', () => {
    expect(money(56000)).toBe('56,000₮');
    expect(toMinorJson(0.1 + 0.2)).toBe(30);
    expect(money(1_051_777_691.3)).toBe('1,051,777,691₮');
    expect(money(1234.5)).toBe('1,235₮');
    expect(avgMinor(10000, 3)).toBe(333333);
    expect(avgMinor(10000, 0)).toBeNull();
  });
  it('өөрчлөлт: өмнөх өгөгдөлгүй бол null (∞% биш)', () => {
    expect(deltaPct(120, 100)).toBe(20);
    expect(deltaPct(80, 100)).toBe(-20);
    expect(deltaPct(80, 0)).toBeNull();
    expect(deltaPct(80, 100, false)).toBeNull();
    expect(marginPct(10000, 6000)).toBe(40);
    expect(marginPct(0, 0)).toBeNull();
  });
  it('тэнхлэгийн богино дүн', () => {
    const u = { k: 'мян', m: 'сая', b: 'тэрбум' };
    expect(moneyShort(1_250_000, u)).toBe('1.3 сая');
    expect(moneyShort(56_000, u)).toBe('56 мян');
    expect(moneyShort(900, u)).toBe('900');
  });
});

describe('dashboard csv', () => {
  const L = Object.fromEntries(
    [
      'period',
      'byDay',
      'byBranch',
      'top',
      'date',
      'branch',
      'code',
      'product',
      'sku',
      'qty',
      'net',
      'receipts',
      'cogs',
      'noData',
    ].map((k) => [k, k]),
  ) as CsvLabels;
  const d = {
    from: '2026-12-01',
    to: '2026-12-02',
    finance: false,
    days: [{ d: '2026-12-01', net: 9000, receipts: 2 }],
    branches: [
      { id: B1, code: 'S01', name: 'Төв, "1"', net: 9000, receipts: 2, has_data: true },
      { id: 'b2', code: 'S02', name: '=cmd', net: null, receipts: null, has_data: false },
    ],
    top: [{ variant_id: 'v', product_name: 'Цай', variant_name: null, sku: 'T-1', qty: 4, net: -2500, cogs: 100 }],
  } as unknown as DashboardData;
  it('BOM, зугтаалт, томьёо хамгаалалт, санхүүгүй бол өртөггүй', () => {
    const csv = dashboardCsv(d, L);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('2026-12-01,9000.00,2');
    expect(csv).toContain('S01,"Төв, ""1""",9000.00,2');
    expect(csv).toContain("S02,'=cmd,noData,");
    expect(csv).toContain('Цай,T-1,4,-2500.00\r\n');
    expect(csv).not.toContain('cogs');
  });
});
