import { STOCK_FILTERS, type StockFilter } from './types';

/** Үлдэгдлийн жагсаалтын шүүлтүүр: URL ↔ төлөв. Сервер, хөтөч хоёр ижил хэмжээгээр хуудаслана. */
export type StockParams = {
  branchId: string;
  q: string;
  status: StockFilter;
  asOf: string | undefined;
  page: number;
};

export const PAGE_SIZE = 20;
export const MIN_QUERY = 2;
export const SEARCH_DEBOUNCE_MS = 300;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseStockParams(get: (k: string) => string | null | undefined, branchIds: string[]): StockParams {
  const b = get('branch');
  const s = get('status') as StockFilter | null;
  const asOf = get('as_of');
  return {
    branchId: b && branchIds.includes(b) ? b : (branchIds[0] ?? ''),
    q: (get('q') ?? '').trim().slice(0, 100),
    status: s && STOCK_FILTERS.includes(s) ? s : 'all',
    asOf: asOf && DATE_RE.test(asOf) ? asOf : undefined,
    page: Math.min(Math.max(Number.parseInt(get('page') ?? '1', 10) || 1, 1), 2000),
  };
}

export function stockQuery(s: Partial<StockParams>): string {
  const p = new URLSearchParams();
  if (s.branchId) p.set('branch', s.branchId);
  if (s.q) p.set('q', s.q);
  if (s.status && s.status !== 'all') p.set('status', s.status);
  if (s.asOf) p.set('as_of', s.asOf);
  if (s.page && s.page > 1) p.set('page', String(s.page));
  const str = p.toString();
  return str ? `?${str}` : '';
}

export function rpcArgs(s: StockParams) {
  return {
    branch_id: s.branchId,
    q: s.q,
    status: s.status,
    as_of: s.asOf ?? null,
    limit: PAGE_SIZE,
    offset: (s.page - 1) * PAGE_SIZE,
  };
}

/** Байгууллагын цагийн бүсээр өнөөдөр (YYYY-MM-DD). */
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(),
  );
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
