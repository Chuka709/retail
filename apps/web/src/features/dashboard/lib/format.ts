import { formatMoney, fromDecimalString, type Minor } from '@retail/shared/money';
import { formatNumber } from '@retail/shared/number';

/** RPC-ийн numeric (JSON тоо) → бүхэл мөнгө. float-оор нэмж хасахгүй; DB нийлбэрийг шууд хөрвүүлнэ. */
export function toMinorJson(v: number | string): Minor {
  return fromDecimalString(typeof v === 'number' ? v.toFixed(2) : v);
}

/** Самбарт бүхэл төгрөгөөр (1,051,777,691₮) — утсан дээр багтана; CSV-д бүтэн нарийвчлалтай. */
export function money(v: number | string, opts?: { symbol?: boolean }): string {
  return formatMoney(wholeMinor(toMinorJson(v)), opts);
}

export function wholeMinor(m: Minor): Minor {
  return (Math.round(m / 100) * 100) as Minor;
}

/** Богино дүн тэнхлэгт: 1,250,000 → «1.3 сая», 56,000 → «56 мян». */
export function moneyShort(v: number, units: { k: string; m: string; b: string }): string {
  const a = Math.abs(v);
  const f = (n: number, u: string) => `${formatNumber(Math.round(n * 10) / 10)} ${u}`;
  if (a >= 1e9) return f(v / 1e9, units.b);
  if (a >= 1e6) return f(v / 1e6, units.m);
  if (a >= 1e3) return f(v / 1e3, units.k);
  return formatNumber(Math.round(v));
}

/** Харьцуулсан өөрчлөлт (%). Өмнөх үе өгөгдөлгүй эсвэл 0 бол null (∞% гэж харуулахгүй). */
export function deltaPct(cur: number, prev: number | null | undefined, prevHasData = true): number | null {
  if (!prevHasData || prev === null || prev === undefined || prev === 0) return null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
}

/** Дундаж баримт: мөнгө ÷ тоо, бүхэл мөнгөөр тойруулна. */
export function avgMinor(net: number, receipts: number): Minor | null {
  if (!receipts) return null;
  return Math.round(toMinorJson(net) / receipts) as Minor;
}

/** Нийт ашгийн хувь (1 оронтой). */
export function marginPct(net: number, cogs: number): number | null {
  if (!net) return null;
  return Math.round(((net - cogs) / net) * 1000) / 10;
}
