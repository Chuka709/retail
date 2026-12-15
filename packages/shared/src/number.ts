/**
 * Тоог хүнд ойлгомжтой харуулах: 56000 → «56,000». Сервер, клиент хоёрт ижил
 * гарахын тулд нэг Intl форматлагч (en-US: таслал, цэг) ашиглана.
 */
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });

export function formatNumber(n: number): string {
  return nf.format(n);
}

/**
 * Мөнгөн дүнгийн талбарт бичих явцад таслал нэмнэ: «56000» → «56,000», «1234.5» → «1,234.5».
 * Тоо, нэг цэг, 2 хүртэл аравтын оронгоос бусдыг хаяна. Хадгалахдаа parseMoney таслалыг арилгана.
 */
export function formatAmountInput(raw: string): string {
  const s = raw.replace(/[^\d.]/g, '');
  const dot = s.indexOf('.');
  const intPart = (dot === -1 ? s : s.slice(0, dot)).replace(/^0+(?=\d)/, '');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (dot === -1) return grouped;
  const frac = s
    .slice(dot + 1)
    .replace(/\./g, '')
    .slice(0, 2);
  return `${grouped || '0'}.${frac}`;
}

/** Курсорын өмнөх цифрийн тоо: таслал нэмэгдсэний дараа курсорыг зөв газарт буцаана. */
export function caretAfterDigits(formatted: string, digitsBefore: number): number {
  if (digitsBefore <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (/[\d.]/.test(formatted.charAt(i))) seen++;
    if (seen === digitsBefore) return i + 1;
  }
  return formatted.length;
}
