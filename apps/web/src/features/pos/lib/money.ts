import { fromDecimalString, type Minor, ZERO } from '@retail/shared/money';

/** RPC-ийн numeric (JSON тоо эсвэл мөр) → бүхэл мөнгө. Тооцоо биш, зөвхөн уншилт. */
export function minor(v: unknown): Minor {
  if (v == null || v === '') return ZERO;
  const s = typeof v === 'number' ? v.toFixed(2) : String(v);
  try {
    return fromDecimalString(s);
  } catch {
    return ZERO;
  }
}

export const PAYMENTS = ['cash', 'card', 'qpay', 'socialpay', 'bank_transfer', 'other'] as const;
export type PaymentMethod = (typeof PAYMENTS)[number];

export type ReceiptData = {
  id: string;
  kind: 'sale' | 'return';
  status: string;
  /** Офлайн хийсэн, синк хүлээж буй баримт (НӨАТ, И-баримтыг синкийн дараа). */
  offline?: boolean;
  receipt_no: string | null;
  sold_at: string;
  subtotal: number | string;
  discount_total: number | string;
  vat_total: number | string;
  city_tax_total: number | string;
  total: number | string;
  customer_tin: string | null;
  original_receipt_no: string | null;
  org: { name: string; legal_name: string; registry_no: string | null };
  branch: { code: string; name: string; address: string | null; phone: string | null };
  device: string | null;
  cashier: string | null;
  items: {
    line_no: number;
    variant_id: string;
    unit_id: string | null;
    sku: string;
    name: string;
    qty: number | string;
    unit_price: number | string;
    discount_amount: number | string;
    line_total: number | string;
    returned_qty: number | string;
  }[];
  payments: { method: PaymentMethod; amount: number | string; tendered: number | string | null }[];
};

export type ShiftReport = {
  id: string;
  status: 'open' | 'closed';
  business_date: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number | string;
  expected_cash: number | string;
  counted_cash: number | string | null;
  cash_difference: number | string | null;
  receipts: number;
  returns: number;
  gross: number | string;
  discounts: number | string;
  returns_total: number | string;
  net: number | string;
  vat: number | string;
  by_method: Partial<Record<PaymentMethod, number | string>>;
  device: string;
  branch: string;
  opened_by: string;
};
