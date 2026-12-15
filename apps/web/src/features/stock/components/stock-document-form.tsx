'use client';
import { CircleAlert, CircleCheck, LoaderCircle, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { FormField } from '@/components/patterns/form-field';
import { type PickedVariant, VariantPicker } from '@/components/patterns/variant-picker';
import { Button, buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/input';
import { MoneyInput } from '@/components/ui/money-input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import { clearStockCache, fetchBalance } from '../lib/client';
import { addDays } from '../lib/params';
import { formatQty, fromMilli, milli, normalizeQty, QTY_RE } from '../lib/qty';
import { type DocKind, ISSUE_REASONS, type IssueReason } from '../lib/types';

type Line = PickedVariant & { key: string; current: string | null | undefined; qty: string; cost: string };
type Short = { variant_id: string; available: string | number };
const COST_RE = /^\d{1,12}(\.\d{1,2})?$/;
const MAX_LINES = 200;

/**
 * Орлого (нийлүүлэгчээс ирсэн бараа) эсвэл зарлага (гэмтсэн, хугацаа дууссан…) — нэг баримт, 200 хүртэл мөр.
 * Баримтын id-г хөтөч үүсгэнэ: сүлжээ тасарч дахин дарсан ч давхар бүртгэгдэхгүй (post_stock_document).
 * Өртөг зөвхөн орлогод оруулна, хаана ч харуулахгүй.
 */
export function StockDocumentForm({
  orgId,
  base,
  kind,
  branches,
  initialBranchId,
  today,
}: {
  orgId: string;
  base: string;
  kind: DocKind;
  branches: { id: string; code: string; name: string }[];
  initialBranchId: string;
  today: string;
}) {
  const t = useTranslations('stock.doc');
  const ts = useTranslations('stock');
  const te = useTranslations('errors');
  const docId = useRef<string>(crypto.randomUUID());
  const [branchId, setBranchId] = useState(initialBranchId);
  const [date, setDate] = useState(today);
  const [supplier, setSupplier] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState<IssueReason | ''>('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [short, setShort] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ id: string; duplicate: boolean } | null>(null);
  const receipt = kind === 'receipt';

  async function add(v: PickedVariant) {
    setDone(null);
    if (lines.some((l) => l.variantId === v.variantId) || lines.length >= MAX_LINES) return;
    const key = crypto.randomUUID();
    setLines((ls) => [...ls, { ...v, key, current: undefined, qty: '', cost: '' }]);
    const current = await fetchBalance(branchId, v.variantId);
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, current } : l)));
  }

  const update = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const qtyOk = (l: Line) => QTY_RE.test(normalizeQty(l.qty)) && milli(normalizeQty(l.qty)) > 0n;
  const costOk = (l: Line) => !receipt || l.cost === '' || COST_RE.test(l.cost.replace(/,/g, ''));
  const after = (l: Line) => {
    if (l.current === undefined || !qtyOk(l)) return null;
    const q = milli(normalizeQty(l.qty));
    return fromMilli(milli(l.current ?? '0') + (receipt ? q : -q));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setShort({});
    if (!lines.length) return setError(t('noLines'));
    if (lines.some((l) => !qtyOk(l) || !costOk(l))) return setError(t('fixLines'));
    if (!receipt && !reason) return setError(t('pickReason'));
    setBusy(true);
    const { data, error: err } = await createClient().rpc('post_stock_document', {
      p_org: orgId,
      p: {
        id: docId.current,
        kind,
        branch_id: branchId,
        business_date: date || null,
        reason: receipt ? null : reason,
        supplier: receipt ? supplier.trim() || null : null,
        reference: receipt ? reference.trim() || null : null,
        note: note.trim() || null,
        lines: lines.map((l) => ({
          variant_id: l.variantId,
          qty: normalizeQty(l.qty),
          ...(receipt && l.cost ? { unit_cost: l.cost.replace(/,/g, '') } : {}),
        })),
      },
    });
    setBusy(false);
    if (err) {
      if (err.hint === 'stock.insufficient' && err.details) {
        try {
          const list = JSON.parse(err.details) as Short[];
          setShort(Object.fromEntries(list.map((x) => [x.variant_id, String(x.available)])));
        } catch {
          // detail уншигдахгүй бол ерөнхий мессеж хангалттай
        }
      }
      return setError(te(errorKey(err)));
    }
    const r = data as { id: string; duplicate?: boolean };
    clearStockCache();
    setDone({ id: r.id, duplicate: !!r.duplicate });
  }

  function reset() {
    docId.current = crypto.randomUUID();
    setLines([]);
    setNote('');
    setSupplier('');
    setReference('');
    setReason('');
    setShort({});
    setError(null);
    setDone(null);
  }

  if (done) {
    return (
      <Card className="flex flex-col items-start gap-4 p-6">
        <p role="status" className="flex items-center gap-2 text-base font-medium">
          <CircleCheck aria-hidden size={20} className="text-success" />
          {done.duplicate ? t('duplicate') : receipt ? t('savedReceipt') : t('savedIssue')}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href={`${base}/documents/${done.id}`} className={buttonClass('primary', 'sm')}>
            {t('openDoc')}
          </Link>
          <Button variant="secondary" size="sm" onClick={reset}>
            {t('another')}
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Card className="grid gap-4 p-5 sm:grid-cols-2">
        <FormField id="doc-branch" label={ts('branch')}>
          <Select
            id="doc-branch"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setLines([]);
              setShort({});
            }}
            disabled={busy}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField id="doc-date" label={t('date')} hint={t('dateHint')}>
          <Input
            id="doc-date"
            type="date"
            className="num"
            value={date}
            min={addDays(today, -366)}
            max={today}
            onChange={(e) => setDate(e.target.value)}
            disabled={busy}
          />
        </FormField>
        {receipt ? (
          <>
            <FormField id="doc-supplier" label={t('supplier')} optionalLabel={t('optional')}>
              <Input
                id="doc-supplier"
                value={supplier}
                maxLength={120}
                placeholder={t('supplierPlaceholder')}
                onChange={(e) => setSupplier(e.target.value)}
                disabled={busy}
              />
            </FormField>
            <FormField id="doc-ref" label={t('reference')} optionalLabel={t('optional')}>
              <Input
                id="doc-ref"
                value={reference}
                maxLength={60}
                onChange={(e) => setReference(e.target.value)}
                disabled={busy}
              />
            </FormField>
          </>
        ) : (
          <FormField id="doc-reason" label={t('reason')}>
            <Select
              id="doc-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value as IssueReason)}
              disabled={busy}
              aria-invalid={(error === t('pickReason') && !reason) || undefined}
            >
              <option value="" disabled>
                {t('pickReason')}
              </option>
              {ISSUE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(`reasons.${r}`)}
                </option>
              ))}
            </Select>
          </FormField>
        )}
        <div className="sm:col-span-2">
          <FormField id="doc-note" label={t('note')} optionalLabel={t('optional')}>
            <Textarea
              id="doc-note"
              rows={2}
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
          </FormField>
        </div>
      </Card>

      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-base font-semibold">{t('items')}</h2>
        <VariantPicker
          orgId={orgId}
          branchId={branchId}
          withPrice={false}
          goodsOnly
          disabled={busy || lines.length >= MAX_LINES}
          onPick={add}
        />
        {lines.length >= MAX_LINES ? <p className="text-sm text-muted">{t('maxLines')}</p> : null}
        {lines.length === 0 ? (
          <p className="rounded-sm bg-surface-sunken px-4 py-6 text-center text-sm text-muted">{t('emptyLines')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">{t('product')}</th>
                  <th className="w-24 px-2 py-2 text-right font-medium">{t('current')}</th>
                  <th className="w-32 px-2 py-2 text-right font-medium">{t('qty')}</th>
                  {receipt ? <th className="w-40 px-2 py-2 text-right font-medium">{t('unitCost')}</th> : null}
                  <th className="w-24 px-2 py-2 text-right font-medium">{t('after')}</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l) => {
                  const a = after(l);
                  const lack = short[l.variantId];
                  const qtyBad = (l.qty !== '' && !qtyOk(l)) || lack !== undefined;
                  return (
                    <tr key={l.key} className="align-top">
                      <td className="px-2 py-2">
                        <span className="block font-medium">{l.label}</span>
                        <span className="num text-xs text-muted">{l.sku}</span>
                        {lack !== undefined ? (
                          <span className="mt-1 block text-xs text-danger">
                            {t('short', { name: l.label, available: formatQty(lack) })}
                          </span>
                        ) : null}
                      </td>
                      <td className="num px-2 py-3 text-right text-muted">
                        {l.current === undefined ? '…' : l.current === null ? '—' : formatQty(l.current)}
                      </td>
                      <td className="px-2 py-2">
                        <Input
                          aria-label={t('qtyOf', { name: l.label })}
                          inputMode="decimal"
                          autoComplete="off"
                          className="num h-9 text-right"
                          value={l.qty}
                          aria-invalid={qtyBad || undefined}
                          onChange={(e) => {
                            update(l.key, { qty: e.target.value });
                            if (lack !== undefined) setShort(({ [l.variantId]: _, ...rest }) => rest);
                          }}
                          disabled={busy}
                        />
                      </td>
                      {receipt ? (
                        <td className="px-2 py-2">
                          <MoneyInput
                            aria-label={t('costOf', { name: l.label })}
                            className="h-9 text-right"
                            value={l.cost}
                            aria-invalid={!costOk(l) || undefined}
                            onValueChange={(v) => update(l.key, { cost: v })}
                            disabled={busy}
                          />
                        </td>
                      ) : null}
                      <td className="num px-2 py-3 text-right">
                        {a === null ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <span className={milli(a) < 0n ? 'text-danger' : undefined}>{formatQty(a)}</span>
                        )}
                      </td>
                      <td className="px-1 py-2">
                        <button
                          type="button"
                          onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                          aria-label={t('removeLine', { name: l.label })}
                          className="flex size-9 items-center justify-center rounded-sm text-muted hover:bg-surface-sunken hover:text-danger"
                          disabled={busy}
                        >
                          <Trash2 aria-hidden size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {receipt ? <p className="mt-2 text-xs text-muted">{t('unitCostHint')}</p> : null}
          </div>
        )}
      </Card>

      <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-end">
        {error ? (
          <p role="alert" className="flex items-center gap-2 text-sm text-danger sm:mr-auto">
            <CircleAlert aria-hidden size={16} />
            {error}
          </p>
        ) : null}
        <Button type="submit" disabled={busy}>
          {busy ? <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : null}
          {receipt ? t('saveReceipt', { count: lines.length }) : t('saveIssue', { count: lines.length })}
        </Button>
      </div>
    </form>
  );
}
