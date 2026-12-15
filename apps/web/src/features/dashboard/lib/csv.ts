import { toDecimalString } from '@retail/shared/money';
import { toMinorJson } from './format';
import type { DashboardData } from './types';

/**
 * Экспорт: аль хэдийн ачаалсан өгөгдлөөс хөтөч дотор CSV үүсгэнэ (нэмэлт DB хүсэлт, egress 0).
 * Excel монгол үсгийг зөв уншихын тулд UTF-8 BOM; тоо таслалгүй (Excel тоо гэж танина).
 */
export type CsvLabels = {
  period: string;
  byDay: string;
  byBranch: string;
  top: string;
  date: string;
  branch: string;
  code: string;
  product: string;
  sku: string;
  qty: string;
  net: string;
  receipts: string;
  cogs: string;
  noData: string;
};

const NUM_RE = /^-?\d+(\.\d+)?$/;

/** Текст нүд: хашилт, таслалыг зугтаана; «=», «+», «-», «@»-ээр эхэлбэл Excel томьёо болохоос сэргийлнэ. */
function cell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'number' || NUM_RE.test(s)) return s;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const row = (cells: (string | number | null | undefined)[]) => cells.map(cell).join(',');
const amount = (v: number | null | undefined) => (v === null || v === undefined ? '' : toDecimalString(toMinorJson(v)));

export function dashboardCsv(d: DashboardData, l: CsvLabels): string {
  const lines: string[] = [row([l.period, d.from, d.to]), ''];
  lines.push(row([l.byDay]), row([l.date, l.net, l.receipts]));
  for (const x of d.days) lines.push(row([x.d, amount(x.net), x.receipts]));
  lines.push('', row([l.byBranch]), row([l.code, l.branch, l.net, l.receipts]));
  for (const b of d.branches)
    lines.push(row(b.has_data ? [b.code, b.name, amount(b.net), b.receipts] : [b.code, b.name, l.noData, '']));
  lines.push('', row([l.top]), row([l.product, l.sku, l.qty, l.net, ...(d.finance ? [l.cogs] : [])]));
  for (const t of d.top) {
    const name = t.variant_name ? `${t.product_name} (${t.variant_name})` : t.product_name;
    lines.push(row([name, t.sku, t.qty, amount(t.net), ...(d.finance ? [amount(t.cogs)] : [])]));
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}
