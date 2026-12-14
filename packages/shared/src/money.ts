/**
 * Мөнгө: клиент талд бүхэл тоогоор (₮ × 100 = «мөнгө»). float-оор тооцохгүй.
 * DB нь numeric(14,2) хадгална; RPC руу илгээхдээ toDecimalString ашиглана.
 */
export type Minor = number & { readonly __brand: 'Minor' };

const MAX = Number.MAX_SAFE_INTEGER;

function assertMinor(n: number): Minor {
  if (!Number.isSafeInteger(n) || Math.abs(n) > MAX) {
    throw new RangeError(`Мөнгөн дүн бүхэл тоо биш: ${n}`);
  }
  return n as Minor;
}

/** «12500», «12,500.50», «12 500₮» → 1250050. Буруу оролтод null. */
export function parseMoney(input: string): Minor | null {
  const cleaned = input.replace(/[\s,₮]/g, '');
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!m) return null;
  const [, sign, whole = '0', frac = ''] = m;
  const minor = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  if (minor > BigInt(MAX)) return null;
  return assertMinor(Number(sign ? -minor : minor));
}

/** DB-ийн numeric утга («12500.50») → бүхэл мөнгө. */
export function fromDecimalString(s: string): Minor {
  const v = parseMoney(s);
  if (v === null) throw new RangeError(`Мөнгөн дүн уншигдсангүй: ${s}`);
  return v;
}

/** Бүхэл мөнгө → RPC руу илгээх numeric мөр («12500.50»). */
export function toDecimalString(v: Minor): string {
  const neg = v < 0;
  const abs = Math.abs(v);
  const whole = Math.trunc(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

export function add(...vals: Minor[]): Minor {
  return assertMinor(vals.reduce((s, v) => s + v, 0));
}

/** Тоо хэмжээгээр үржүүлэх (qty нь 3 хүртэл аравтын оронтой) — банкны бус, энгийн тойрог. */
export function multiply(v: Minor, qty: number): Minor {
  const q = Math.round(qty * 1000);
  return assertMinor(Math.round((v * q) / 1000));
}

/** Харуулах: 1250000 → «12,500₮», 1250050 → «12,500.50₮». */
export function formatMoney(v: Minor, opts: { symbol?: boolean } = {}): string {
  const neg = v < 0;
  const abs = Math.abs(v);
  const whole = Math.trunc(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = abs % 100;
  const body = frac === 0 ? whole : `${whole}.${String(frac).padStart(2, '0')}`;
  return `${neg ? '−' : ''}${body}${opts.symbol === false ? '' : '₮'}`;
}

export const ZERO = 0 as Minor;
export const toMinor = assertMinor;
