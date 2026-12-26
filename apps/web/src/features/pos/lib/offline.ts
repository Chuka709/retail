import { add, type Minor, multiply, toDecimalString } from '@retail/shared/money';
import { minor, type PaymentMethod, type ReceiptData } from './money';
import { idbAll, idbDelete, idbGet, idbPut } from './offline-db';

export type CatalogItem = {
  variant_id: string;
  sku: string;
  label: string;
  price: number | string;
  barcodes: { code: string; unit_id: string | null; factor: number | string }[];
};

export type Catalog = {
  branch_id: string;
  at: string;
  org: ReceiptData['org'];
  branch: ReceiptData['branch'];
  items: CatalogItem[];
};

export type QueuedSale = {
  id: string;
  org_id: string;
  branch_id: string;
  shift_id: string;
  receipt_no: string;
  sold_at: string;
  items: { variant_id: string; unit_id: string | null; qty: string; unit_price: string; discount_amount: string }[];
  payments: { method: PaymentMethod; amount: string; tendered: string | null }[];
  /** Синк татгалзсан бол серверийн алдааны түлхүүр (errors.*) — дахин илгээхгүй, кассир/менежер харна. */
  error?: string;
};

/** Дарааллын тоо өөрчлөгдөхөд (нэмэх, синк) бусад компонентод мэдэгдэх. */
export const QUEUE_EVENT = 'retail-pos-queue';
const notify = () => window.dispatchEvent(new Event(QUEUE_EVENT));

export const loadCatalog = (branchId: string) => idbGet<Catalog>('catalog', branchId);
export const saveCatalog = (c: Catalog) => idbPut('catalog', c);
export const listQueue = (orgId: string) =>
  idbAll<QueuedSale>('queue').then((all) =>
    all.filter((q) => q.org_id === orgId).sort((a, b) => a.sold_at.localeCompare(b.sold_at)),
  );
export async function enqueueSale(s: QueuedSale) {
  await idbPut('queue', s);
  notify();
}
export async function dequeueSale(id: string) {
  await idbDelete('queue', id);
  notify();
}
export async function markSaleError(s: QueuedSale, error: string) {
  await idbPut('queue', { ...s, error });
  notify();
}

/** Татгалзсан борлуулалтыг дахин илгээх дараалалд (эрх, тохиргоог зассаны дараа). */
export async function retryFailed(orgId: string) {
  for (const q of await listQueue(orgId)) {
    if (q.error) {
      const { error: _e, ...rest } = q;
      await idbPut('queue', rest);
    }
  }
  notify();
}

/** Бар код эсвэл SKU-гаар (pos_lookup-тэй адил: эхлээд бар код, дараа SKU). */
export function findInCatalog(c: Catalog, code: string) {
  const v = code.trim();
  for (const it of c.items) {
    const bc = it.barcodes.find((b) => b.code === v);
    if (bc) return { item: it, unitId: bc.unit_id, factor: Number(bc.factor) || 1 };
  }
  const up = v.toUpperCase();
  const it = c.items.find((i) => i.sku.toUpperCase() === up);
  return it ? { item: it, unitId: null, factor: 1 } : null;
}

export function searchCatalog(c: Catalog, q: string, limit = 8) {
  const needle = q.trim().toLowerCase();
  if (needle.length < 2) return [];
  return c.items
    .filter((i) => i.label.toLowerCase().includes(needle) || i.sku.toLowerCase().includes(needle))
    .slice(0, limit);
}

/**
 * Офлайн баримтын дугаар: S01-K1-X + цаг (36-тын тоо). Серверийн дараалсан дугаартай (S01-K1-000123)
 * давхцахгүй, нэг кассын дотор давтагдахгүй.
 */
export function offlineReceiptNo(branchCode: string, deviceCode: string, at = Date.now()) {
  return `${branchCode}-${deviceCode}-X${at.toString(36)}`.toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

/** Сүлжээ тасарсан (fetch бүтэлгүйтсэн) эсэх — серверийн татгалзлаас ялгана. */
export function isNetworkError(err: { message?: string; code?: string } | null | undefined) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err) return false;
  return !err.code && /fetch|network|load failed/i.test(err.message ?? '');
}

/** Офлайн борлуулалтаас дэлгэцэнд, хэвлэхэд баримт (НӨАТ-ыг синкийн дараа сервер тооцно). */
export function offlineReceipt(
  s: QueuedSale,
  c: Pick<Catalog, 'org' | 'branch'>,
  device: string,
  names: Map<string, { label: string; sku: string }>,
): ReceiptData {
  const lines = s.items.map((i, n) => {
    const gross = multiply(minor(i.unit_price), Number(i.qty));
    const total = (gross - minor(i.discount_amount)) as Minor;
    return {
      line_no: n + 1,
      variant_id: i.variant_id,
      unit_id: i.unit_id,
      sku: names.get(i.variant_id)?.sku ?? '',
      name: names.get(i.variant_id)?.label ?? '',
      qty: i.qty,
      unit_price: i.unit_price,
      discount_amount: i.discount_amount,
      line_total: toDecimalString(total),
      returned_qty: 0,
      _total: total,
    };
  });
  return {
    id: s.id,
    kind: 'sale',
    status: 'offline',
    offline: true,
    receipt_no: s.receipt_no,
    sold_at: s.sold_at,
    subtotal: toDecimalString(add(...lines.map((l) => multiply(minor(l.unit_price), Number(l.qty))))),
    discount_total: toDecimalString(add(...lines.map((l) => minor(l.discount_amount)))),
    vat_total: 0,
    city_tax_total: 0,
    total: toDecimalString(add(...lines.map((l) => l._total))),
    customer_tin: null,
    original_receipt_no: null,
    org: c.org,
    branch: c.branch,
    device,
    cashier: null,
    items: lines.map(({ _total, ...l }) => l),
    payments: s.payments,
  };
}
