/** public.dashboard RPC-ийн хариу. Мөнгө JSON тоогоор ирнэ (numeric → number); харуулахдаа lib/format. */
export type DashKpi = {
  rows: number;
  days: number;
  net: number;
  gross: number;
  discounts: number;
  returns: number;
  receipts: number;
  return_receipts: number;
  items_qty: number;
  /** Зөвхөн reports.finance.view эрхтэйд; бусдад null. */
  cogs: number | null;
  cost_missing: number | null;
  updated_at: string | null;
};

export type DashPrev = Pick<DashKpi, 'rows' | 'net' | 'receipts' | 'items_qty' | 'cogs' | 'cost_missing'>;

export type DashBranch = {
  id: string;
  code: string;
  name: string;
  lat: number | null;
  lng: number | null;
  net: number | null;
  receipts: number | null;
  prev_net: number | null;
  has_data: boolean;
  prev_has_data: boolean;
};

export type DashTop = {
  variant_id: string;
  product_name: string;
  variant_name: string | null;
  sku: string;
  qty: number;
  net: number;
  cogs: number | null;
};

export type DashboardData = {
  from: string;
  to: string;
  prev_from: string;
  prev_to: string;
  today: string;
  finance: boolean;
  kpi: DashKpi;
  prev: DashPrev;
  days: { d: string; net: number; receipts: number }[];
  payments: Record<string, number>;
  branches: DashBranch[];
  hours: { h: number; net: number; receipts: number }[];
  top: DashTop[];
};

export const PAYMENT_METHODS = ['cash', 'card', 'qpay', 'socialpay', 'bank_transfer', 'other'] as const;
