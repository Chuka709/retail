'use client';
import { add, formatMoney, type Minor, multiply, toDecimalString, ZERO } from '@retail/shared/money';
import { CircleAlert, LoaderCircle, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import { minor, PAYMENTS, type PaymentMethod, type ReceiptData } from '../lib/money';

/** Тоо: «2.000» → 2 (касс бүхэл ширхгээр буцаана). */
const whole = (v: unknown) => Math.trunc(Number(String(v)));

/**
 * Буцаалт: баримтын дугаараар эх баримтыг олж, мөр бүрээс буцаах тоог сонгоно (өмнө буцаасныг хасна).
 * Мөнгийг эх үнээр, хөнгөлөлтийг тоонд хувь тэнцүүлэн. Дүнгийн хязгаар, эрхийг сервер шалгана.
 */
export function ReturnPanel({
  orgId,
  shiftId,
  onDone,
}: {
  orgId: string;
  shiftId: string;
  onDone: (r: ReceiptData) => void;
}) {
  const t = useTranslations('pos');
  const te = useTranslations('errors');
  const [no, setNo] = useState('');
  const [orig, setOrig] = useState<ReceiptData | null>(null);
  const [qty, setQty] = useState<Record<number, number>>({});
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const returnId = useRef<string | null>(null);

  async function find(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOrig(null);
    const { data, error: err } = await createClient().rpc('pos_receipt', { p_org: orgId, p: { receipt_no: no } });
    if (err) return setError(te(errorKey(err)));
    const r = data as ReceiptData | null;
    if (r?.kind !== 'sale') return setError(t('return.notFound'));
    if (r.status === 'voided') return setError(t('return.voided'));
    setOrig(r);
    setQty({});
    returnId.current = null;
    setMethod((r.payments[0]?.method as PaymentMethod) ?? 'cash');
  }

  const lines = (orig?.items ?? []).map((i) => {
    const left = whole(i.qty) - whole(i.returned_qty);
    const n = Math.min(qty[i.line_no] ?? 0, left);
    // Хөнгөлөлтийг тоонд хувь тэнцүүлэн: discount × n / qty (бүхэл мөнгөөр тойрно)
    const disc = whole(i.qty) > 0 ? multiply(minor(i.discount_amount), n / whole(i.qty)) : ZERO;
    return { ...i, left, n, disc, amount: (multiply(minor(i.unit_price), n) - disc) as Minor };
  });
  const chosen = lines.filter((l) => l.n > 0);
  const total = chosen.length ? add(...chosen.map((l) => l.amount)) : ZERO;

  async function submit() {
    if (!orig || !chosen.length) return;
    setError(null);
    returnId.current ??= crypto.randomUUID();
    setBusy(true);
    const supabase = createClient();
    const { data, error: err } = await supabase.rpc('pos_checkout', {
      p: {
        id: returnId.current,
        shift_id: shiftId,
        kind: 'return',
        original_sale_id: orig.id,
        items: chosen.map((l) => ({
          variant_id: l.variant_id,
          unit_id: l.unit_id,
          qty: String(l.n),
          unit_price: toDecimalString(minor(l.unit_price)),
          discount_amount: toDecimalString(l.disc),
        })),
        payments: [{ method, amount: toDecimalString(total) }],
      },
    });
    if (err) {
      setBusy(false);
      return setError(te(errorKey(err)));
    }
    const { data: receipt } = await supabase.rpc('pos_receipt', {
      p_org: orgId,
      p: { id: (data as { id: string }).id },
    });
    setBusy(false);
    setOrig(null);
    setNo('');
    returnId.current = null;
    if (receipt) onDone(receipt as ReceiptData);
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-4">
        <form onSubmit={find} className="flex gap-2">
          <label htmlFor="ret-no" className="sr-only">
            {t('return.receiptNo')}
          </label>
          <Input
            id="ret-no"
            autoFocus
            autoComplete="off"
            className="num"
            placeholder={t('return.placeholder')}
            value={no}
            onChange={(e) => setNo(e.target.value)}
            disabled={busy}
          />
          <Button type="submit" variant="secondary" disabled={busy || no.trim().length < 3}>
            <Search aria-hidden size={16} />
            {t('return.find')}
          </Button>
        </form>
      </Card>

      {orig ? (
        <Card className="flex flex-col gap-4 p-4">
          <p className="text-sm text-muted">
            {t('return.original', { no: orig.receipt_no ?? '—', total: formatMoney(minor(orig.total)) })}
          </p>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-2 py-2 font-medium">{t('product')}</th>
                <th className="px-2 py-2 text-right font-medium">{t('return.sold')}</th>
                <th className="w-32 px-2 py-2 text-right font-medium">{t('return.qty')}</th>
                <th className="px-2 py-2 text-right font-medium">{t('lineTotal')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lines.map((l) => (
                <tr key={l.line_no}>
                  <td className="px-2 py-2">
                    <span className="block font-medium">{l.name}</span>
                    <span className="num text-xs text-muted">{formatMoney(minor(l.unit_price))}</span>
                  </td>
                  <td className="num px-2 py-2 text-right">
                    {whole(l.qty)}
                    {whole(l.returned_qty) > 0 ? (
                      <span className="block text-xs text-muted">
                        {t('return.already', { n: whole(l.returned_qty) })}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-2">
                    <Input
                      type="number"
                      min={0}
                      max={l.left}
                      step={1}
                      inputMode="numeric"
                      className="num h-9 text-right"
                      aria-label={t('return.qtyOf', { name: l.name })}
                      value={l.n}
                      onChange={(e) => {
                        returnId.current = null;
                        setQty((q) => ({ ...q, [l.line_no]: Math.max(0, Math.trunc(Number(e.target.value) || 0)) }));
                      }}
                      disabled={busy || l.left <= 0}
                    />
                  </td>
                  <td className="num px-2 py-2 text-right">{l.n > 0 ? formatMoney(l.amount) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('return.refundMethod')}>
              {PAYMENTS.map((p) => (
                <Button
                  key={p}
                  role="radio"
                  aria-checked={method === p}
                  variant={method === p ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setMethod(p)}
                  disabled={busy}
                >
                  {t(`payments.${p}`)}
                </Button>
              ))}
            </div>
            <div className="flex flex-col items-end gap-2">
              <p className="text-sm text-muted">
                {t('return.refund')} <span className="num text-lg font-semibold text-text">{formatMoney(total)}</span>
              </p>
              <Button variant="danger" onClick={submit} disabled={busy || !chosen.length}>
                {busy ? (
                  <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
                ) : null}
                {t('return.submit')}
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {error ? (
        <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
          <CircleAlert aria-hidden size={14} />
          {error}
        </p>
      ) : null}
    </div>
  );
}
