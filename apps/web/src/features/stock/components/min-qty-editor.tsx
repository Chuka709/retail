'use client';
import { CircleCheck, LoaderCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import { clearStockCache } from '../lib/client';
import { normalizeQty, plainQty, QTY_RE } from '../lib/qty';
import type { Qty } from '../lib/types';

type Row = { branch_id: string; code: string; name: string; min_qty: Qty | null; reorder_qty: Qty | null };

/** Доод хэмжээ, захиалах хэмжээ (stock.settings). Хоосон бол арилгана. «Бүх салбарт» эрхтэй салбар бүрт. */
export function MinQtyEditor({
  orgId,
  variantId,
  rows,
  initialBranchId,
}: {
  orgId: string;
  variantId: string;
  rows: Row[];
  initialBranchId: string | undefined;
}) {
  const t = useTranslations('stock.item');
  const ts = useTranslations('stock');
  const te = useTranslations('errors');
  const router = useRouter();
  const first = rows.find((r) => r.branch_id === initialBranchId) ?? rows[0];
  const [branchId, setBranchId] = useState(first?.branch_id ?? '');
  const [min, setMin] = useState(first?.min_qty == null ? '' : plainQty(first.min_qty));
  const [reorder, setReorder] = useState(first?.reorder_qty == null ? '' : plainQty(first.reorder_qty));
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!first) return null;

  const pickBranch = (id: string) => {
    const r = rows.find((x) => x.branch_id === id);
    setBranchId(id);
    setMin(r?.min_qty == null ? '' : plainQty(r.min_qty));
    setReorder(r?.reorder_qty == null ? '' : plainQty(r.reorder_qty));
    setMsg(null);
  };
  const bad = (v: string) => v.trim() !== '' && !QTY_RE.test(normalizeQty(v));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (bad(min) || bad(reorder)) return setMsg({ ok: false, text: te('stock.bad_qty') });
    setBusy(true);
    const { data, error } = await createClient().rpc('set_stock_min', {
      p_org: orgId,
      p: {
        variant_id: variantId,
        ...(all ? { all_branches: true } : { branch_id: branchId }),
        min_qty: min.trim() ? normalizeQty(min) : null,
        reorder_qty: reorder.trim() ? normalizeQty(reorder) : null,
      },
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: te(errorKey(error)) });
    clearStockCache();
    setMsg({ ok: true, text: t('minSaved', { count: Number(data ?? 0) }) });
    router.refresh();
  }

  return (
    <Card className="p-5">
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold">{t('minTitle')}</h2>
          <p className="text-sm text-muted">{t('minLead')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField id="min-branch" label={ts('branch')}>
            <Select
              id="min-branch"
              value={branchId}
              onChange={(e) => pickBranch(e.target.value)}
              disabled={busy || all}
            >
              {rows.map((r) => (
                <option key={r.branch_id} value={r.branch_id}>
                  {r.code} · {r.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="min-qty" label={t('minQty')}>
            <Input
              id="min-qty"
              inputMode="decimal"
              autoComplete="off"
              className="num text-right"
              value={min}
              aria-invalid={bad(min) || undefined}
              onChange={(e) => setMin(e.target.value)}
              disabled={busy}
            />
          </FormField>
          <FormField id="reorder-qty" label={t('reorderQty')} optionalLabel={ts('doc.optional')}>
            <Input
              id="reorder-qty"
              inputMode="decimal"
              autoComplete="off"
              className="num text-right"
              value={reorder}
              aria-invalid={bad(reorder) || undefined}
              onChange={(e) => setReorder(e.target.value)}
              disabled={busy}
            />
          </FormField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {rows.length > 1 ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={all}
                onChange={(e) => setAll(e.target.checked)}
                disabled={busy}
              />
              {t('allBranches')}
            </label>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-3">
            {msg ? (
              <p
                role={msg.ok ? 'status' : 'alert'}
                className={msg.ok ? 'flex items-center gap-1.5 text-sm text-success' : 'text-sm text-danger'}
              >
                {msg.ok ? <CircleCheck aria-hidden size={14} /> : null}
                {msg.text}
              </p>
            ) : null}
            <Button type="submit" size="sm" disabled={busy}>
              {busy ? <LoaderCircle aria-hidden size={14} className="animate-spin motion-reduce:animate-none" /> : null}
              {t('saveMin')}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
