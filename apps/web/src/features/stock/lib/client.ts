'use client';
import { createClient } from '@/lib/supabase/browser';
import { rpcArgs, type StockParams, stockQuery } from './params';
import type { StockPage, StocktakeLines } from './types';

/**
 * Хөтчөөс Supabase руу шууд (Vercel функц дуудахгүй). invoker RPC тул RLS хэрэглэгчийн эрхээр шүүнэ.
 * Ижил шүүлтүүрийг 30 сек санах ойд хадгална (шүүлтүүр хооронд буцаж дарахад сервер рүү явахгүй).
 */
const TTL_MS = 30_000;
const MAX_ENTRIES = 50;
const cache = new Map<string, { at: number; data: StockPage }>();

export function clearStockCache() {
  cache.clear();
}

export async function fetchStockPage(orgId: string, s: StockParams, signal: AbortSignal): Promise<StockPage> {
  const key = `${orgId}${stockQuery(s)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  const { data, error } = await createClient()
    .rpc('stock_list', { p_org: orgId, p: rpcArgs(s) })
    .abortSignal(signal);
  if (error || !data) throw error ?? new Error('stock_list_failed');
  const r = data as { items: StockPage['items']; has_more: boolean };
  const result = { items: r.items, hasMore: r.has_more };
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), data: result });
  return result;
}

/** Нэг салбарын одоогийн үлдэгдэл (өртөггүй багана). Мөр алга бол null = өгөгдөл ирээгүй. */
export async function fetchBalance(branchId: string, variantId: string): Promise<string | null> {
  const { data } = await createClient()
    .from('stock_balances')
    .select('qty')
    .eq('branch_id', branchId)
    .eq('variant_id', variantId)
    .maybeSingle();
  return data?.qty == null ? null : String(data.qty);
}

export async function fetchStocktakeLines(
  orgId: string,
  id: string,
  filter: 'all' | 'diff',
  offset: number,
): Promise<StocktakeLines> {
  const { data, error } = await createClient().rpc('stocktake_lines_list', {
    p_org: orgId,
    p: { stocktake_id: id, filter, limit: 100, offset },
  });
  if (error || !data) throw error ?? new Error('stocktake_lines_failed');
  return data as StocktakeLines;
}
