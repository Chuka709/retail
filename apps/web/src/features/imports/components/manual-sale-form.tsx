'use client';
import { add, formatMoney, type Minor, multiply, parseMoney, toDecimalString, ZERO } from '@retail/shared/money';
import { CircleAlert, CircleCheck, LoaderCircle, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { type PickedVariant, VariantPicker } from '@/components/patterns/variant-picker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import { money } from '../lib/format';

type Line = PickedVariant & { key: string; qty: string; unitPrice: string; discount: string };
const PAYMENTS = ['cash', 'card', 'qpay', 'socialpay', 'bank_transfer', 'other'] as const;
const QTY = /^\d{1,9}(\.\d{1,3})?$/;

/** «2026-12-15T14:30» (datetime-local) хэлбэрээр одоогийн цаг. */
function nowLocal() {
  const d = new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function lineTotal(l: Line): Minor | null {
  const price = parseMoney(l.unitPrice || '');
  const disc = l.discount.trim() === '' ? ZERO : parseMoney(l.discount);
  if (price === null || disc === null || !QTY.test(l.qty.trim()) || Number(l.qty) <= 0) return null;
  const gross = multiply(price, Number(l.qty));
  return gross - disc >= 0 ? ((gross - disc) as Minor) : null;
}

/**
 * Борлуулалт гараар: POS-гүй салбар, эсвэл өмнөх өдрийн баримтыг нөхөж оруулахад.
 * record_sale (source = manual) — POS-той ижил дүрмээр татвар, үлдэгдэл, нэгтгэлийг тооцно.
 * Баримт бүр өөрийн id-тай тул сүлжээ тасраад дахин дарвал давхар бүртгэгдэхгүй.
 */
export function ManualSaleForm({
  orgId,
  branches,
}: {
  orgId: string;
  branches: { id: string; code: string; name: string }[];
}) {
  const t = useTranslations('imports.manual');
  const te = useTranslations('errors');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [soldAt, setSoldAt] = useState('');
  const [receiptNo, setReceiptNo] = useState('');
  const [payment, setPayment] = useState<(typeof PAYMENTS)[number]>('cash');
  const [lines, setLines] = useState<Line[]>([]);
  const [saleId, setSaleId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Цагийг зөвхөн хөтөч дээр тавина (сервер, хөтөч хоёрын цаг зөрж hydration алдаа гаргахгүй).
  useEffect(() => setSoldAt(nowLocal()), []);

  const totals = lines.map(lineTotal);
  const invalid = totals.some((x) => x === null);
  const total = invalid ? null : add(...(totals as Minor[]));

  const update = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setSaleId(null);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    if (!lines.length) return setError(t('noLines'));
    if (invalid || total === null) return setError(t('fixLines'));
    if (!soldAt) return setError(te('date'));
    const when = new Date(soldAt);
    if (Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 5 * 60_000) return setError(t('futureDate'));

    const id = saleId ?? crypto.randomUUID();
    setSaleId(id);
    setBusy(true);
    const { error: err } = await createClient().rpc('record_sale', {
      p: {
        id,
        organization_id: orgId,
        branch_id: branchId,
        kind: 'sale',
        source: 'manual',
        sold_at: when.toISOString(),
        receipt_no: receiptNo.trim() || null,
        items: lines.map((l) => {
          const disc = l.discount.trim() === '' ? ZERO : (parseMoney(l.discount) as Minor);
          return {
            variant_id: l.variantId,
            qty: l.qty.trim(),
            unit_price: toDecimalString(parseMoney(l.unitPrice) as Minor),
            discount_amount: toDecimalString(disc),
          };
        }),
        payments: [{ method: payment, amount: toDecimalString(total) }],
      },
    });
    setBusy(false);
    if (err) return setError(te(errorKey(err)));
    setDone(t('saleSaved', { total: formatMoney(total) }));
    setLines([]);
    setReceiptNo('');
    setSaleId(null);
  }

  if (!branches.length) return <p className="text-sm text-muted">{t('noBranches')}</p>;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Card className="grid gap-4 p-5 sm:grid-cols-3">
        <FormField id="sale-branch" label={t('branch')}>
          <Select id="sale-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} disabled={busy}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="sale-at" label={t('soldAt')} hint={t('soldAtHint')}>
          <Input
            id="sale-at"
            type="datetime-local"
            value={soldAt}
            max={nowLocal()}
            onChange={(e) => setSoldAt(e.target.value)}
            aria-describedby={describedBy('sale-at')}
            disabled={busy}
            required
          />
        </FormField>
        <FormField id="sale-receipt" label={t('receiptNo')} optionalLabel={t('optional')}>
          <Input
            id="sale-receipt"
            value={receiptNo}
            maxLength={64}
            onChange={(e) => setReceiptNo(e.target.value)}
            disabled={busy}
          />
        </FormField>
      </Card>

      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-base font-semibold">{t('items')}</h2>
        <VariantPicker
          orgId={orgId}
          branchId={branchId}
          disabled={busy}
          onPick={(v) => {
            setDone(null);
            setSaleId(null);
            setLines((ls) => [
              ...ls,
              { ...v, key: crypto.randomUUID(), qty: '1', unitPrice: v.price ?? '', discount: '' },
            ]);
          }}
        />
        {lines.length === 0 ? (
          <p className="rounded-sm bg-surface-sunken px-4 py-6 text-center text-sm text-muted">{t('emptyLines')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">{t('product')}</th>
                  <th className="w-24 px-2 py-2 text-right font-medium">{t('qty')}</th>
                  <th className="w-36 px-2 py-2 text-right font-medium">{t('unitPrice')}</th>
                  <th className="w-32 px-2 py-2 text-right font-medium">{t('discount')}</th>
                  <th className="w-32 px-2 py-2 text-right font-medium">{t('lineTotal')}</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l, i) => {
                  const lt = totals[i];
                  return (
                    <tr key={l.key}>
                      <td className="px-2 py-2">
                        <span className="block font-medium">{l.label}</span>
                        <span className="num text-xs text-muted">{l.sku}</span>
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          aria-label={t('qtyOf', { name: l.label })}
                          inputMode="decimal"
                          className="num h-9 text-right"
                          value={l.qty}
                          aria-invalid={!QTY.test(l.qty.trim()) || Number(l.qty) <= 0 || undefined}
                          onChange={(e) => update(l.key, { qty: e.target.value.replace(',', '.') })}
                          disabled={busy}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <MoneyInput
                          aria-label={t('priceOf', { name: l.label })}
                          className="num h-9 text-right"
                          value={l.unitPrice}
                          aria-invalid={parseMoney(l.unitPrice || '') === null || undefined}
                          onValueChange={(v) => update(l.key, { unitPrice: v })}
                          disabled={busy}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <MoneyInput
                          aria-label={t('discountOf', { name: l.label })}
                          className="num h-9 text-right"
                          value={l.discount}
                          onValueChange={(v) => update(l.key, { discount: v })}
                          disabled={busy}
                        />
                      </td>
                      <td className="num px-2 py-2 text-right whitespace-nowrap">
                        {lt == null ? <span className="text-danger">{t('badLine')}</span> : formatMoney(lt)}
                      </td>
                      <td className="px-1 py-2 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('removeLine', { name: l.label })}
                          onClick={() => {
                            setLines((ls) => ls.filter((x) => x.key !== l.key));
                            setSaleId(null);
                          }}
                          disabled={busy}
                        >
                          <Trash2 aria-hidden size={16} />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between">
        <FormField id="sale-payment" label={t('payment')}>
          <Select
            id="sale-payment"
            className="sm:w-56"
            value={payment}
            onChange={(e) => setPayment(e.target.value as (typeof PAYMENTS)[number])}
            disabled={busy}
          >
            {PAYMENTS.map((p) => (
              <option key={p} value={p}>
                {t(`payments.${p}`)}
              </option>
            ))}
          </Select>
        </FormField>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <p className="text-sm text-muted">
            {t('total')}{' '}
            <span className="num text-lg font-semibold text-text">
              {total === null ? '—' : money(toDecimalString(total))}
            </span>
          </p>
          <Button type="submit" disabled={busy || lines.length === 0}>
            {busy ? <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : null}
            {t('saveSale')}
          </Button>
        </div>
      </Card>

      {error ? (
        <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
          <CircleAlert aria-hidden size={14} />
          {error}
        </p>
      ) : null}
      {done ? (
        <p className="flex items-center gap-1.5 text-sm text-success" role="status">
          <CircleCheck aria-hidden size={14} />
          {done}
        </p>
      ) : null}
    </form>
  );
}
