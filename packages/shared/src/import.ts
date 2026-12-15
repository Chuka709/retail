/**
 * Excel/CSV импорт: баганыг талбартай тааруулах, мөрийг хэвшүүлэх (хөтөч дээр).
 *
 * Хөтөч файлыг өөрөө задалж, мөр бүрийг энд хэвшүүлээд серверт илгээнэ. Сервер дахин шалгана
 * (public.import_validate) — энд зөвхөн хэлбэрийн алдааг эрт харуулж, ачааллыг багасгана.
 * Тоо, мөнгийг string-ээр дамжуулна (float арифметик хийхгүй): «56,000» → "56000", «1,234.5» → "1234.5".
 */

export const IMPORT_ENTITIES = ['products', 'stock', 'sales'] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];

export type ProductField = 'name' | 'sku' | 'barcode' | 'category' | 'brand' | 'unit' | 'price' | 'vat';
export type StockField = 'branch' | 'sku' | 'barcode' | 'qty';
export type SalesField =
  'receipt' | 'sold_at' | 'branch' | 'sku' | 'barcode' | 'qty' | 'price' | 'discount' | 'payment';
export type ImportField = ProductField | StockField | SalesField;

export type FieldDef = {
  key: ImportField;
  /** Заавал байх багана (тааруулаагүй бол импорт эхлэхгүй). */
  required: boolean;
  /** Толгойн нэрс (жижиг үсгээр, хоосон зай, тэмдэггүй харьцуулна). */
  synonyms: readonly string[];
};

const S = {
  name: ['нэр', 'барааныйнэр', 'бараа', 'name', 'productname', 'product', 'title'],
  sku: ['sku', 'код', 'барааныкод', 'дотоодкод', 'артикул', 'code', 'itemcode', 'productcode'],
  barcode: ['баркод', 'баркод', 'зураасанкод', 'barcode', 'ean', 'gtin', 'upc'],
  category: ['ангилал', 'төрөл', 'category', 'group', 'бүлэг'],
  brand: ['брэнд', 'бренд', 'үйлдвэрлэгч', 'brand', 'manufacturer'],
  unit: ['нэгж', 'хэмжихнэгж', 'unit', 'uom'],
  price: ['үнэ', 'зарахүнэ', 'борлуулахүнэ', 'нэгжүнэ', 'price', 'unitprice', 'saleprice', 'retailprice'],
  vat: ['нөат', 'нөаттөрөл', 'vat', 'tax', 'vattype'],
  branch: ['салбар', 'салбарынкод', 'дэлгүүр', 'branch', 'store', 'shop', 'location'],
  qty: ['тоо', 'тоохэмжээ', 'тоошир', 'үлдэгдэл', 'qty', 'quantity', 'count', 'stock', 'onhand'],
  receipt: ['баримт', 'баримтындугаар', 'баримтынд', 'чек', 'receipt', 'receiptno', 'invoice', 'orderid', 'order'],
  sold_at: ['огноо', 'огноо цаг', 'огноо_цаг', 'борлуулсанцаг', 'цаг', 'date', 'datetime', 'soldat', 'time'],
  discount: ['хөнгөлөлт', 'хямдрал', 'discount'],
  payment: ['төлбөр', 'төлбөрийнхэлбэр', 'төлбөртөрөл', 'payment', 'paymentmethod', 'tender'],
} as const;

export const IMPORT_FIELDS: Record<ImportEntity, readonly FieldDef[]> = {
  products: [
    { key: 'name', required: true, synonyms: S.name },
    { key: 'sku', required: false, synonyms: S.sku },
    { key: 'barcode', required: false, synonyms: S.barcode },
    { key: 'category', required: false, synonyms: S.category },
    { key: 'brand', required: false, synonyms: S.brand },
    { key: 'unit', required: false, synonyms: S.unit },
    { key: 'price', required: false, synonyms: S.price },
    { key: 'vat', required: false, synonyms: S.vat },
  ],
  stock: [
    { key: 'branch', required: true, synonyms: S.branch },
    { key: 'sku', required: false, synonyms: S.sku },
    { key: 'barcode', required: false, synonyms: S.barcode },
    { key: 'qty', required: true, synonyms: S.qty },
  ],
  sales: [
    { key: 'receipt', required: true, synonyms: S.receipt },
    { key: 'sold_at', required: true, synonyms: S.sold_at },
    { key: 'branch', required: true, synonyms: S.branch },
    { key: 'sku', required: false, synonyms: S.sku },
    { key: 'barcode', required: false, synonyms: S.barcode },
    { key: 'qty', required: true, synonyms: S.qty },
    { key: 'price', required: true, synonyms: S.price },
    { key: 'discount', required: false, synonyms: S.discount },
    { key: 'payment', required: false, synonyms: S.payment },
  ],
};

/** Бараа, үлдэгдэл, борлуулалтад SKU эсвэл бар кодын аль нэг багана хэрэгтэй (бараанд — нэр хангалттай). */
export function missingRequired(entity: ImportEntity, mapping: Mapping): ImportField[] {
  const missing = IMPORT_FIELDS[entity].filter((f) => f.required && mapping[f.key] == null).map((f) => f.key);
  if (entity !== 'products' && mapping.sku == null && mapping.barcode == null) missing.push('sku');
  return missing;
}

/** Талбар → баганын индекс (0-ээс). Тааруулаагүй бол null/байхгүй. */
export type Mapping = Partial<Record<ImportField, number | null>>;

export function headerKey(h: unknown): string {
  return String(h ?? '')
    .toLowerCase()
    .replace(/[\s_\-./:()#№*]+/g, '')
    .trim();
}

/** Толгойн нэрээр баганыг автоматаар тааруулна. Өмнөх тааруулга (нэрээр) давуу. */
export function guessMapping(
  entity: ImportEntity,
  headers: readonly unknown[],
  previous?: Partial<Record<ImportField, string>> | null,
): Mapping {
  const keys = headers.map(headerKey);
  const used = new Set<number>();
  const out: Mapping = {};
  for (const f of IMPORT_FIELDS[entity]) {
    let idx = -1;
    const prev = previous?.[f.key];
    if (prev) idx = keys.findIndex((k, i) => !used.has(i) && k === headerKey(prev));
    if (idx < 0) idx = keys.findIndex((k, i) => !used.has(i) && f.synonyms.some((s) => headerKey(s) === k));
    if (idx < 0)
      idx = keys.findIndex(
        (k, i) =>
          !used.has(i) &&
          k.length >= 3 &&
          f.synonyms.some((s) => headerKey(s).length >= 3 && k.startsWith(headerKey(s))),
      );
    if (idx >= 0) {
      out[f.key] = idx;
      used.add(idx);
    }
  }
  return out;
}

/** Тааруулгыг толгойн нэрээр хадгална (дараагийн импортод ашиглана). */
export function mappingByName(mapping: Mapping, headers: readonly unknown[]): Partial<Record<ImportField, string>> {
  const out: Partial<Record<ImportField, string>> = {};
  for (const [k, i] of Object.entries(mapping)) {
    if (typeof i === 'number' && headers[i] != null) out[k as ImportField] = String(headers[i]);
  }
  return out;
}

// ---------------------------------------------------------------------
// Утгыг хэвшүүлэх
// ---------------------------------------------------------------------
export type RowError = { field: ImportField; code: string; value?: string };

type Parsed = { ok: true; value: string | null } | { ok: false };

function cellText(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v).replace(/ /g, ' ').trim();
}

/**
 * Аравтын тоо: «56,000» «56 000» «1,234.50» «2500₮» «2500 төг» → "56000", "1234.5", "2500".
 * Таслал нь мянгатын тусгаарлагч (3 оронгоор), цэг нь аравтын. Хэт олон аравтын орон бол алдаа.
 */
export function parseDecimal(v: unknown, maxFraction: number): Parsed {
  if (v == null || v === '') return { ok: true, value: null };
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return { ok: false };
    // Excel-ийн float (1234.5600000001)-ийг зөвхөн форматлахдаа тойруулна (арифметик биш).
    const s = v.toFixed(maxFraction);
    return finishDecimal(s.includes('.') ? s.replace(/\.?0+$/, '') : s, maxFraction);
  }
  let s = cellText(v)
    .replace(/[₮$]|төгрөг|төг\.?|mnt/gi, '')
    .replace(/\s+/g, '');
  if (s === '') return { ok: true, value: null };
  if (s.includes(',')) {
    // «1,234,567.89» — таслалын дараа яг 3 орон
    if (!/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return { ok: false };
    s = s.replace(/,/g, '');
  }
  return finishDecimal(s, maxFraction);
}

function finishDecimal(s: string, maxFraction: number): Parsed {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return { ok: false };
  const intPart = (m[1] ?? '').replace(/^0+(?=\d)/, '');
  if ((m[2] ?? '').length > maxFraction || intPart.length > 12) return { ok: false };
  const frac = (m[2] ?? '').replace(/0+$/, '');
  return { ok: true, value: frac ? `${intPart}.${frac}` : intPart };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function validDate(y: number, mo: number, d: number, h: number, mi: number, se: number): boolean {
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || se > 59) return false;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= days;
}

function fmt(y: number, mo: number, d: number, h: number, mi: number, se: number): string | null {
  if (!validDate(y, mo, d, h, mi, se)) return null;
  return `${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}:${pad(se)}`;
}

/**
 * Огноо, цаг → "YYYY-MM-DDTHH:MM:SS" (байгууллагын цагийн бүс дэх орон нутгийн цаг).
 * Дэмжинэ: 2026-12-10 10:15, 2026/12/10, 2026.12.10 10:15:30, 10.12.2026 10:15, Excel-ийн огноо (Date эсвэл серийн тоо).
 * Цаггүй бол 12:00 (өдрийн дунд — цагийн бүсээр өдөр солигдохгүй).
 */
export function parseLocalDateTime(v: unknown): Parsed {
  if (v == null || v === '') return { ok: true, value: null };
  if (v instanceof Date) {
    // read-excel-file нүдний харагдах огноо, цагийг UTC-ээр өгнө.
    if (Number.isNaN(v.getTime())) return { ok: false };
    const hasTime = v.getUTCHours() + v.getUTCMinutes() + v.getUTCSeconds() > 0;
    const r = fmt(
      v.getUTCFullYear(),
      v.getUTCMonth() + 1,
      v.getUTCDate(),
      hasTime ? v.getUTCHours() : 12,
      hasTime ? v.getUTCMinutes() : 0,
      hasTime ? v.getUTCSeconds() : 0,
    );
    return r ? { ok: true, value: r } : { ok: false };
  }
  if (typeof v === 'number') {
    // Excel серийн огноо (1900 систем): 1 = 1900-01-01, 25569 = 1970-01-01
    if (!(v > 36526 && v < 73051)) return { ok: false };
    const ms = Math.round((v - 25569) * 86400) * 1000;
    return parseLocalDateTime(new Date(ms));
  }
  const s = cellText(v);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) {
    const r = fmt(Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? +m[4] : 12, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
    return r ? { ok: true, value: r } : { ok: false };
  }
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) {
    const r = fmt(Number(m[3]), Number(m[2]), Number(m[1]), m[4] ? +m[4] : 12, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
    return r ? { ok: true, value: r } : { ok: false };
  }
  return { ok: false };
}

const PAYMENT: Record<string, string> = {
  бэлэн: 'cash',
  бэлнээр: 'cash',
  cash: 'cash',
  карт: 'card',
  картаар: 'card',
  card: 'card',
  pos: 'card',
  qpay: 'qpay',
  кюпэй: 'qpay',
  socialpay: 'socialpay',
  шилжүүлэг: 'bank_transfer',
  дансаар: 'bank_transfer',
  данс: 'bank_transfer',
  банк: 'bank_transfer',
  bank: 'bank_transfer',
  banktransfer: 'bank_transfer',
  transfer: 'bank_transfer',
  бусад: 'other',
  other: 'other',
};

const VAT: Record<string, string> = {
  standard: 'standard',
  нөаттэй: 'standard',
  тийм: 'standard',
  yes: 'standard',
  '10': 'standard',
  '10%': 'standard',
  zero: 'zero',
  '0': 'zero',
  '0%': 'zero',
  тэг: 'zero',
  exempt: 'exempt',
  чөлөөлөгдсөн: 'exempt',
  нөатгүй: 'exempt',
  үгүй: 'exempt',
  no: 'exempt',
};

const SKU_RE = /^[A-Z0-9][A-Z0-9._\-/]{0,39}$/;
const BARCODE_RE = /^[0-9A-Za-z-]{4,32}$/;

function textOf(v: unknown, max: number): Parsed {
  const s = cellText(v).replace(/\s+/g, ' ');
  if (s === '') return { ok: true, value: null };
  return s.length > max ? { ok: false } : { ok: true, value: s };
}

function barcodeOf(v: unknown): Parsed {
  if (v == null || v === '') return { ok: true, value: null };
  // Excel тоон нүд: 8650001234567 → "8650001234567" (1.2E+12 хэлбэргүй)
  const s = typeof v === 'number' && Number.isInteger(v) ? v.toFixed(0) : cellText(v).replace(/\s+/g, '');
  if (s === '') return { ok: true, value: null };
  return BARCODE_RE.test(s) ? { ok: true, value: s } : { ok: false };
}

function skuOf(v: unknown): Parsed {
  const s = (typeof v === 'number' && Number.isInteger(v) ? v.toFixed(0) : cellText(v))
    .replace(/\s+/g, '')
    .toUpperCase();
  if (s === '') return { ok: true, value: null };
  return SKU_RE.test(s) ? { ok: true, value: s } : { ok: false };
}

function lookup(table: Record<string, string>, v: unknown): Parsed {
  const s = headerKey(v);
  if (s === '') return { ok: true, value: null };
  const hit = table[s] ?? table[cellText(v).toLowerCase()];
  return hit ? { ok: true, value: hit } : { ok: false };
}

type FieldParser = { parse: (v: unknown) => Parsed; code: string };

const PARSERS: Record<ImportField, FieldParser> = {
  name: { parse: (v) => textOf(v, 200), code: 'too_long' },
  sku: { parse: skuOf, code: 'bad_sku' },
  barcode: { parse: barcodeOf, code: 'bad_barcode' },
  category: { parse: (v) => textOf(v, 60), code: 'too_long' },
  brand: { parse: (v) => textOf(v, 60), code: 'too_long' },
  unit: { parse: (v) => textOf(v, 20), code: 'too_long' },
  price: { parse: (v) => parseDecimal(v, 2), code: 'bad_money' },
  vat: { parse: (v) => lookup(VAT, v), code: 'bad_vat' },
  branch: { parse: (v) => textOf(v, 120), code: 'too_long' },
  qty: { parse: (v) => parseDecimal(v, 3), code: 'bad_qty' },
  receipt: {
    parse: (v) => (typeof v === 'number' && Number.isInteger(v) ? textOf(v.toFixed(0), 64) : textOf(v, 64)),
    code: 'too_long',
  },
  sold_at: { parse: parseLocalDateTime, code: 'bad_date' },
  discount: { parse: (v) => parseDecimal(v, 2), code: 'bad_money' },
  payment: { parse: (v) => lookup(PAYMENT, v), code: 'bad_payment' },
};

export type NormalizedRow = {
  /** Тааруулсан баганын анхны утга (алдааг харуулахад). */
  raw: Partial<Record<ImportField, string>>;
  normalized: Partial<Record<ImportField, string>>;
  errors: RowError[];
};

/** Мөрийг хэвшүүлнэ. Хоосон мөр бол null (алгасна). */
export function normalizeRow(entity: ImportEntity, cells: readonly unknown[], mapping: Mapping): NormalizedRow | null {
  const raw: NormalizedRow['raw'] = {};
  const normalized: NormalizedRow['normalized'] = {};
  const errors: RowError[] = [];
  let any = false;
  for (const f of IMPORT_FIELDS[entity]) {
    const idx = mapping[f.key];
    if (idx == null) continue;
    const cell = cells[idx];
    const text = cellText(cell);
    if (text === '') continue;
    any = true;
    raw[f.key] = text.length > 120 ? `${text.slice(0, 120)}…` : text;
    const p = PARSERS[f.key];
    const r = p.parse(cell);
    if (!r.ok) errors.push({ field: f.key, code: p.code, value: raw[f.key] });
    else if (r.value != null) normalized[f.key] = r.value;
  }
  if (!any) return null;

  const req = (field: ImportField) => {
    if (normalized[field] == null && !errors.some((e) => e.field === field)) errors.push({ field, code: 'required' });
  };
  if (entity === 'products') {
    if (normalized.name == null && normalized.sku == null && normalized.barcode == null) req('name');
  } else {
    if (
      normalized.sku == null &&
      normalized.barcode == null &&
      !errors.some((e) => e.field === 'sku' || e.field === 'barcode')
    )
      errors.push({ field: 'sku', code: 'required' });
    for (const f of IMPORT_FIELDS[entity]) if (f.required) req(f.key);
  }
  if (entity === 'sales' && normalized.qty != null && /^0+(\.0+)?$/.test(normalized.qty)) {
    errors.push({ field: 'qty', code: 'bad_qty', value: raw.qty });
    delete normalized.qty;
  }
  return { raw, normalized, errors };
}

/** Серверт илгээх хэсгийн хэмжээ (import_stage_rows ≤ 5000). */
export const IMPORT_STAGE_CHUNK = 2000;
export const IMPORT_MAX_ROWS = 100_000;
export const IMPORT_MAX_FILE_BYTES = 20 * 1024 * 1024;
