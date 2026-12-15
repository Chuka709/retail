import { z } from 'zod';

/** Барааны жагсаалтын шүүлтүүр: URL-аас уншина, URL болгон бичнэ. Хуудас, хайлтын API хоёр хуваалцана. */
export type ListParams = {
  q: string;
  categoryId: string | undefined;
  brandId: string | undefined;
  archived: boolean;
  page: number;
};

const uuidOrUndef = (v: string | null | undefined) => (v && z.uuid().safeParse(v).success ? v : undefined);

export function parseListParams(get: (k: string) => string | null | undefined): ListParams {
  return {
    q: (get('q') ?? '').trim().slice(0, 100),
    categoryId: uuidOrUndef(get('category')),
    brandId: uuidOrUndef(get('brand')),
    archived: get('archived') === '1',
    page: Math.min(Math.max(Number.parseInt(get('page') ?? '1', 10) || 1, 1), 2000),
  };
}

export function listQuery(s: Partial<ListParams>): string {
  const p = new URLSearchParams();
  if (s.q) p.set('q', s.q);
  if (s.categoryId) p.set('category', s.categoryId);
  if (s.brandId) p.set('brand', s.brandId);
  if (s.archived) p.set('archived', '1');
  if (s.page && s.page > 1) p.set('page', String(s.page));
  const str = p.toString();
  return str ? `?${str}` : '';
}

/** Нэг хуудсанд 20 мөр: хариу жижиг, egress бага. Сервер, хөтөч хоёр ижил хэмжээгээр хуудаслана. */
export const PAGE_SIZE = 20;

/** Нэг тэмдэгтээр хайхад бараг бүх бараа таарна: хүсэлт илгээхгүй, 2-оос эхэлнэ. */
export const MIN_QUERY = 2;
export const SEARCH_DEBOUNCE_MS = 300;
