/**
 * Тоо ширхэгийг харуулах: «56000» → «56,000», «1234.500» → «1,234.5», сөрөг нь «−3».
 * float руу хөрвүүлэхгүй — мөрөөр бүлэглэнэ (numeric(14,3)).
 */
export function formatQty(v: unknown): string {
  if (v == null || v === '') return '';
  const s = String(v);
  const m = /^(-?)(\d+)(\.\d+)?$/.exec(s);
  if (!m) return s;
  const frac = (m[3] ?? '').replace(/\.?0+$/, '');
  return `${m[1] ? '−' : ''}${(m[2] ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac}`;
}

/** Хэрэглэгчийн оруулсан тоо: 1–9 оронтой бүхэл, 3 хүртэл аравтын орон. «1,5» → «1.5». */
export const QTY_RE = /^\d{1,9}(\.\d{1,3})?$/;
export const normalizeQty = (s: string) => s.replace(',', '.').replace(/\s/g, '').trim();

/** 3 аравтын оронтой тоог бүхэл (×1000) BigInt болгоно: зөрүү, нийлбэрийг float алдаагүй тооцно. */
export function milli(v: unknown): bigint {
  const s = String(v ?? '0').trim();
  const neg = s.startsWith('-');
  const [w = '0', f = ''] = s.replace('-', '').split('.');
  const x = BigInt(w || '0') * 1000n + BigInt(`${f}000`.slice(0, 3));
  return neg ? -x : x;
}

export function fromMilli(x: bigint): string {
  const neg = x < 0n;
  const a = neg ? -x : x;
  const frac = (a % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${a / 1000n}${frac ? `.${frac}` : ''}`;
}

/** «+5», «−2», «0» — тэмдэгтэй зөрүү. */
export function signedQty(v: unknown): string {
  const x = milli(v);
  if (x === 0n) return '0';
  return x > 0n ? `+${formatQty(fromMilli(x))}` : formatQty(fromMilli(x));
}

/** Талбарт засах утга: «5.000» → «5», таслалгүй. null → ''. */
export function plainQty(v: unknown): string {
  if (v == null || v === '') return '';
  return fromMilli(milli(v));
}
