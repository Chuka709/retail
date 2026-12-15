'use client';
import { createClient } from '@/lib/supabase/browser';
import type { ProductListItem } from '../server/queries';
import { type ListParams, listQuery, PAGE_SIZE } from './list-params';

export type SearchResult = { items: ProductListItem[]; hasMore: boolean };

/**
 * Бичих явцад хайх: хөтчөөс Supabase руу шууд (Vercel-ийн функц дуудахгүй).
 * search_products нь invoker функц тул RLS хэрэглэгчийн эрхээр шүүнэ; өртөг, ашиг буцаахгүй.
 * Хариуг 30 секунд санах ойд хадгална: ижил хайлтыг дахин бичвэл сервер рүү явахгүй.
 */
const TTL_MS = 30_000;
const MAX_ENTRIES = 50;
const cache = new Map<string, { at: number; data: SearchResult }>();

/** Жагсаалтын хуудас серверээс шинээр зурагдах бүрт (бараа нэмж, засаад буцахад) хуучин хариуг хаяна. */
export function clearSearchCache() {
  cache.clear();
}

export async function searchProductsLive(orgId: string, s: ListParams, signal: AbortSignal): Promise<SearchResult> {
  const key = `${orgId}${listQuery(s)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;

  const { data, error } = await createClient()
    .rpc('search_products', {
      p_org: orgId,
      p: {
        q: s.q,
        category_id: s.categoryId ?? null,
        brand_id: s.brandId ?? null,
        archived: s.archived,
        limit: PAGE_SIZE,
        offset: (s.page - 1) * PAGE_SIZE,
      },
    })
    .abortSignal(signal);
  if (error || !data) throw error ?? new Error('search_failed');
  const r = data as { items: ProductListItem[]; has_more: boolean };
  const result = { items: r.items, hasMore: r.has_more };
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), data: result });
  return result;
}
