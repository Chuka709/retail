import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { rpcArgs, type StockParams } from '../lib/params';
import type {
  BranchAlert,
  DocKind,
  IssueReason,
  Qty,
  StockPage,
  StocktakeLines,
  StocktakeStatus,
  VariantStock,
} from '../lib/types';

/**
 * 1.6 Үлдэгдэл — унших. Бүгд invoker RPC (RLS + stock.view), хязгаартай, өртөг буцаахгүй.
 * Free plan: нэг хуудсанд 1–2 RPC, тоолох асуулга зөвхөн анхааруулгад (салбар бүрт нэг мөр).
 */
export const getStockAlerts = cache(async (orgId: string): Promise<BranchAlert[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('stock_alerts', { p_org: orgId });
  if (error || !data) return [];
  return data as BranchAlert[];
});

export const getStockPage = cache(async (orgId: string, s: StockParams): Promise<StockPage | null> => {
  if (!s.branchId) return { items: [], hasMore: false };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('stock_list', { p_org: orgId, p: rpcArgs(s) });
  if (error || !data) return null;
  const r = data as { items: StockPage['items']; has_more: boolean };
  return { items: r.items, hasMore: r.has_more };
});

export type StockDocument = {
  id: string;
  kind: DocKind;
  branch_id: string;
  branch_code: string;
  branch_name: string;
  reason: IssueReason | null;
  supplier: string | null;
  reference: string | null;
  note: string | null;
  business_date: string;
  line_count: number;
  created_at: string;
  by: string | null;
};

export type StockDocumentDetail = StockDocument & {
  lines: {
    line: number;
    variant_id: string;
    product_name: string;
    variant_name: string | null;
    sku: string;
    unit: string;
    qty: Qty;
  }[];
};

export const DOC_PAGE_SIZE = 20;

export const listStockDocuments = cache(
  async (
    orgId: string,
    f: { branchId?: string | undefined; kind?: DocKind | undefined; page: number },
  ): Promise<{ items: StockDocument[]; hasMore: boolean }> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('stock_documents_list', {
      p_org: orgId,
      p: {
        branch_id: f.branchId ?? null,
        kind: f.kind ?? null,
        limit: DOC_PAGE_SIZE,
        offset: (f.page - 1) * DOC_PAGE_SIZE,
      },
    });
    if (error || !data) return { items: [], hasMore: false };
    const r = data as { items: StockDocument[]; has_more: boolean };
    return { items: r.items, hasMore: r.has_more };
  },
);

export const getStockDocument = cache(async (orgId: string, id: string): Promise<StockDocumentDetail | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('stock_document_get', { p_org: orgId, p_id: id });
  if (error || !data) return null;
  return data as StockDocumentDetail;
});

export type Stocktake = {
  id: string;
  branch_id: string;
  branch_code: string;
  branch_name: string;
  status: StocktakeStatus;
  note: string | null;
  created_at: string;
  posted_at: string | null;
  by: string | null;
  counted?: number;
  can_count?: boolean;
  can_post?: boolean;
};

export const listStocktakes = cache(
  async (orgId: string, page: number): Promise<{ items: Stocktake[]; hasMore: boolean }> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('stocktakes_list', {
      p_org: orgId,
      p: { limit: DOC_PAGE_SIZE, offset: (page - 1) * DOC_PAGE_SIZE },
    });
    if (error || !data) return { items: [], hasMore: false };
    const r = data as { items: Stocktake[]; has_more: boolean };
    return { items: r.items, hasMore: r.has_more };
  },
);

export const getStocktake = cache(async (orgId: string, id: string): Promise<Stocktake | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('stocktake_get', { p_org: orgId, p_id: id });
  if (error || !data) return null;
  return data as Stocktake;
});

export const STOCKTAKE_PAGE_SIZE = 100;

export const getStocktakeLines = cache(
  async (orgId: string, id: string, filter: 'all' | 'diff'): Promise<StocktakeLines> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('stocktake_lines_list', {
      p_org: orgId,
      p: { stocktake_id: id, filter, limit: STOCKTAKE_PAGE_SIZE, offset: 0 },
    });
    if (error || !data) return { items: [], has_more: false, counted: 0, plus: 0, minus: 0 };
    return data as StocktakeLines;
  },
);

export const getVariantStock = cache(
  async (orgId: string, variantId: string, branchId: string | undefined): Promise<VariantStock | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('stock_variant', {
      p_org: orgId,
      p: { variant_id: variantId, branch_id: branchId ?? null, limit: 30, offset: 0 },
    });
    if (error || !data) return null;
    return data as VariantStock;
  },
);
