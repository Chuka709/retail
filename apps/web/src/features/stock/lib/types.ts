/** 1.6 Үлдэгдэл — төрлүүд (RPC-ийн хариу). Өртөг хэзээ ч ирэхгүй. */
export type StockStatus = 'nodata' | 'negative' | 'out' | 'low' | 'ok';
export type StockFilter = 'all' | 'attention' | 'low' | 'out' | 'negative' | 'nodata';
export const STOCK_FILTERS: StockFilter[] = ['all', 'attention', 'low', 'out', 'negative', 'nodata'];

/** numeric(14,3) jsonb-ээс тоо эсвэл мөр хэлбэрээр ирнэ. */
export type Qty = number | string;

export type StockRow = {
  variant_id: string;
  product_id: string;
  product_name: string;
  variant_name: string | null;
  sku: string;
  unit: string;
  qty: Qty | null;
  min_qty: Qty | null;
  status: StockStatus;
};

export type StockPage = { items: StockRow[]; hasMore: boolean };

export type BranchAlert = {
  branch_id: string;
  code: string;
  name: string;
  tracked: number;
  with_data: number;
  low: number;
  out: number;
  negative: number;
};

export type IssueReason = 'damaged' | 'expired' | 'internal_use' | 'lost' | 'supplier_return' | 'other';
export const ISSUE_REASONS: IssueReason[] = ['damaged', 'expired', 'internal_use', 'lost', 'supplier_return', 'other'];

export type DocKind = 'receipt' | 'issue';

export type StocktakeStatus = 'draft' | 'counting' | 'review' | 'posted' | 'cancelled';

export type StocktakeLine = {
  variant_id: string;
  product_name: string;
  variant_name: string | null;
  sku: string;
  unit: string;
  system_qty: Qty | null;
  counted_qty: Qty;
  diff: Qty;
  counted_at: string;
};

export type StocktakeLines = {
  items: StocktakeLine[];
  has_more: boolean;
  counted: number;
  plus: number;
  minus: number;
};

export type MovementType =
  'sale' | 'sale_return' | 'receipt' | 'transfer_out' | 'transfer_in' | 'adjustment' | 'stocktake' | 'opening' | 'void';

export type HistoryRow = {
  id: number;
  type: MovementType;
  qty: Qty;
  business_date: string;
  occurred_at: string;
  source_type: string;
  source_id: string;
  balance_after: Qty;
  reason: IssueReason | null;
  note: string | null;
  supplier: string | null;
  reference: string | null;
  by: string | null;
};

export type VariantStock = {
  variant_id: string;
  product_id: string;
  product_name: string;
  variant_name: string | null;
  sku: string;
  unit: string;
  track_stock: boolean;
  branches: {
    branch_id: string;
    code: string;
    name: string;
    qty: Qty | null;
    min_qty: Qty | null;
    reorder_qty: Qty | null;
    status: StockStatus;
    can_settings: boolean;
  }[];
  history: HistoryRow[];
  has_more: boolean;
};
