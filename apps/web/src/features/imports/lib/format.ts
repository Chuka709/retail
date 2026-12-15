import { formatMoney, fromDecimalString } from '@retail/shared/money';

/** «56000» → «56,000», «1234.5» → «1,234.5». float руу хөрвүүлэхгүй (мөрөөр бүлэглэнэ). */
export function groupDecimal(v: unknown): string {
  if (v == null || v === '') return '';
  const s = String(v);
  const m = /^(-?)(\d+)(\.\d+)?$/.exec(s);
  if (!m) return s;
  const frac = (m[3] ?? '').replace(/\.?0+$/, '');
  return `${m[1] ? '−' : ''}${(m[2] ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac}`;
}

export function money(v: unknown): string {
  if (v == null || v === '') return '';
  const s = typeof v === 'number' ? v.toFixed(2) : String(v);
  try {
    return formatMoney(fromDecimalString(s));
  } catch {
    return s;
  }
}
