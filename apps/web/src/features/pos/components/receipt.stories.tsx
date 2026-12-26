import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReceiptData, ShiftReport } from '../lib/money';
import { Receipt } from './receipt';
import { ShiftReportView } from './shift-report';

const sale: ReceiptData = {
  id: 's1',
  kind: 'sale',
  status: 'completed',
  receipt_no: 'S01-K1-000123',
  sold_at: '2026-12-26T05:30:00Z',
  subtotal: '33500.00',
  discount_total: '500.00',
  vat_total: '3000.00',
  city_tax_total: 0,
  total: '33000.00',
  customer_tin: null,
  original_receipt_no: null,
  org: { name: 'Хүнсний дэлгүүр', legal_name: 'Жишээ ХХК', registry_no: '1234567' },
  branch: { code: 'S01', name: 'Төв салбар', address: 'СБД, 1-р хороо', phone: null },
  device: 'K1',
  cashier: 'Болд',
  items: [
    {
      line_no: 1,
      variant_id: 'v1',
      unit_id: null,
      sku: 'TEA-100',
      name: 'Цай 100г',
      qty: '3',
      unit_price: '10000.00',
      discount_amount: '500.00',
      line_total: '29500.00',
      returned_qty: 0,
    },
    {
      line_no: 2,
      variant_id: 'v2',
      unit_id: null,
      sku: 'MILK-1',
      name: 'Сүү 1л',
      qty: '1',
      unit_price: '3500.00',
      discount_amount: '0.00',
      line_total: '3500.00',
      returned_qty: 0,
    },
  ],
  payments: [{ method: 'cash', amount: '33000.00', tendered: '40000.00' }],
};

const meta = { title: 'POS/Баримт', component: Receipt, args: { data: sale } } satisfies Meta<typeof Receipt>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Sale: Story = {};

/** Офлайн: НӨАТ-ын мөргүй, синкийн дараа бүртгэгдэнэ гэсэн тайлбартай. */
export const Offline: Story = {
  args: {
    data: { ...sale, offline: true, status: 'offline', receipt_no: 'S01-K1-XMJ4K2Q9', vat_total: 0, cashier: null },
  },
};

export const Return: Story = {
  args: {
    data: {
      ...sale,
      kind: 'return',
      receipt_no: 'S01-K1-000124',
      original_receipt_no: 'S01-K1-000123',
      items: sale.items.slice(1),
      discount_total: 0,
      subtotal: '3500.00',
      total: '3500.00',
      vat_total: '318.18',
      payments: [{ method: 'cash', amount: '3500.00', tendered: null }],
    },
  },
};

const report: ShiftReport = {
  id: 'sh1',
  status: 'closed',
  business_date: '2026-12-26',
  opened_at: '2026-12-26T01:00:00Z',
  closed_at: '2026-12-26T10:00:00Z',
  opening_cash: '50000.00',
  expected_cash: '79500.00',
  counted_cash: '79000.00',
  cash_difference: '-500.00',
  receipts: 42,
  returns: 1,
  gross: '412000.00',
  discounts: '2000.00',
  returns_total: '3500.00',
  net: '406500.00',
  vat: '36954.55',
  by_method: { cash: '33000.00', card: '280000.00', qpay: '93500.00' },
  device: 'K1 Касс 1',
  branch: 'S01 · Төв салбар',
  opened_by: 'Болд',
};

/** Z-тайлан (ээлж хаасны дараа), бэлэн мөнгөний зөрүүтэй. */
export const ShiftZReport: StoryObj<typeof ShiftReportView> = {
  render: () => <ShiftReportView report={report} />,
};
