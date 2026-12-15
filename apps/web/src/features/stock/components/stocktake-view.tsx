'use client';
import { formatNumber } from '@retail/shared/number';
import { CircleAlert, CircleCheck, LoaderCircle, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { type PickedVariant, VariantPicker } from '@/components/patterns/variant-picker';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import { clearStockCache, fetchBalance, fetchStocktakeLines } from '../lib/client';
import { formatQty, milli, normalizeQty, plainQty, QTY_RE, signedQty } from '../lib/qty';
import type { StocktakeLine, StocktakeLines } from '../lib/types';

type Pending = PickedVariant & { system: string | null | undefined; qty: string };

/**
 * Тооллого: бараа хайж (бар код уншигчаар ч) тоолсон тоог хадгална. Хадгалах бүрт тухайн агшны системийн
 * үлдэгдлийг агшин зургаар авна — тоолох хооронд зарагдсан бараа зөрүү болж гарахгүй (stocktake_post
 * зөвхөн зөрүүг одоогийн үлдэгдэл дээр нэмнэ). Тоолоогүй бараанд хүрэхгүй.
 */
export function StocktakeView({
  orgId,
  stocktakeId,
  branchId,
  open,
  canCount,
  canPost,
  initial,
}: {
  orgId: string;
  stocktakeId: string;
  branchId: string;
  open: boolean;
  canCount: boolean;
  canPost: boolean;
  initial: StocktakeLines;
}) {
  const t = useTranslations('stock.take');
  const ts = useTranslations('stock');
  const te = useTranslations('errors');
  const router = useRouter();
  const [filter, setFilter] = useState<'all' | 'diff'>('all');
  const [data, setData] = useState<StocktakeLines>(initial);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const editable = open && canCount;

  async function reload(f = filter) {
    try {
      setData(await fetchStocktakeLines(orgId, stocktakeId, f, 0));
    } catch {
      setError(te('generic'));
    }
  }

  async function more() {
    setBusy('more');
    try {
      const r = await fetchStocktakeLines(orgId, stocktakeId, filter, data.items.length);
      setData({ ...r, items: [...data.items, ...r.items] });
    } catch {
      setError(te('generic'));
    }
    setBusy(null);
  }

  async function save(variantId: string, counted: string | null) {
    setError(null);
    if (counted !== null && !QTY_RE.test(normalizeQty(counted))) return setError(t('badQty'));
    setBusy(variantId);
    const { error: err } = await createClient().rpc('stocktake_count', {
      p_org: orgId,
      p: {
        stocktake_id: stocktakeId,
        lines: [{ variant_id: variantId, counted_qty: counted === null ? null : normalizeQty(counted) }],
      },
    });
    setBusy(null);
    if (err) {
      setError(te(errorKey(err)));
      if (err.hint === 'stocktake.closed') router.refresh();
      return false;
    }
    setEdits(({ [variantId]: _, ...rest }) => rest);
    await reload();
    return true;
  }

  async function pick(v: PickedVariant) {
    setError(null);
    const existing = data.items.find((l) => l.variant_id === v.variantId);
    if (existing) {
      setEdits((e) => ({ ...e, [v.variantId]: e[v.variantId] ?? plainQty(existing.counted_qty) }));
      document.getElementById(`count-${v.variantId}`)?.focus();
      return;
    }
    setPending({ ...v, system: undefined, qty: '' });
    const system = await fetchBalance(branchId, v.variantId);
    setPending((p) => (p && p.variantId === v.variantId ? { ...p, system } : p));
    requestAnimationFrame(() => document.getElementById('count-new')?.focus());
  }

  async function post() {
    const changes = data.plus + data.minus;
    if (!window.confirm(`${t('postTitle')}\n\n${t('postLead', { count: changes })}`)) return;
    setBusy('post');
    setError(null);
    const { data: r, error: err } = await createClient().rpc('stocktake_post', { p_org: orgId, p_id: stocktakeId });
    setBusy(null);
    if (err) return setError(te(errorKey(err)));
    clearStockCache();
    setNotice(t('postedOk', { count: Number((r as { changed?: number }).changed ?? 0) }));
    router.refresh();
  }

  async function cancel() {
    if (!window.confirm(`${t('cancelTitle')}\n\n${t('cancelLead')}`)) return;
    setBusy('cancel');
    setError(null);
    const { error: err } = await createClient().rpc('stocktake_cancel', { p_org: orgId, p_id: stocktakeId });
    setBusy(null);
    if (err) return setError(te(errorKey(err)));
    router.refresh();
  }

  const diffTone = (d: unknown) => {
    const x = milli(d);
    return x > 0n ? 'text-success' : x < 0n ? 'text-danger' : 'text-muted';
  };

  const row = (l: StocktakeLine) => {
    const edit = edits[l.variant_id];
    const id = `count-${l.variant_id}`;
    return (
      <tr key={l.variant_id}>
        <td className="px-4 py-3">
          <span className="block font-medium">
            {l.product_name}
            {l.variant_name ? <span className="font-normal text-muted"> · {l.variant_name}</span> : null}
          </span>
          <span className="num text-xs text-muted">{l.sku}</span>
        </td>
        <td className="num px-4 py-3 text-right text-muted">{l.system_qty == null ? '—' : formatQty(l.system_qty)}</td>
        <td className="px-4 py-2 text-right">
          {editable ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (edit !== undefined) void save(l.variant_id, edit);
              }}
            >
              <Input
                id={id}
                aria-label={t('countedOf', { name: l.product_name })}
                inputMode="decimal"
                autoComplete="off"
                className="num ml-auto h-9 w-28 text-right"
                value={edit ?? plainQty(l.counted_qty)}
                aria-invalid={(edit !== undefined && !QTY_RE.test(normalizeQty(edit))) || undefined}
                onChange={(e) => setEdits((x) => ({ ...x, [l.variant_id]: e.target.value }))}
                onBlur={() => {
                  if (edit !== undefined && milli(normalizeQty(edit)) !== milli(l.counted_qty)) {
                    void save(l.variant_id, edit);
                  } else if (edit !== undefined) {
                    setEdits(({ [l.variant_id]: _, ...rest }) => rest);
                  }
                }}
                disabled={busy === l.variant_id}
              />
            </form>
          ) : (
            <span className="num">{formatQty(l.counted_qty)}</span>
          )}
        </td>
        <td className={cn('num px-4 py-3 text-right font-medium', diffTone(l.diff))}>{signedQty(l.diff)}</td>
        {editable ? (
          <td className="px-2 py-2">
            <button
              type="button"
              onClick={() => void save(l.variant_id, null)}
              aria-label={t('remove', { name: l.product_name })}
              className="flex size-9 items-center justify-center rounded-sm text-muted hover:bg-surface-sunken hover:text-danger"
              disabled={busy !== null}
            >
              <Trash2 aria-hidden size={16} />
            </button>
          </td>
        ) : null}
      </tr>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3">
        {(
          [
            ['summaryCounted', data.counted, 'text-text'],
            ['summaryPlus', data.plus, 'text-success'],
            ['summaryMinus', data.minus, 'text-danger'],
          ] as const
        ).map(([k, v, tone]) => (
          <Card key={k} className="flex flex-col gap-1 p-4">
            <span className="text-sm text-muted">{t(k)}</span>
            <span className={cn('num text-2xl font-semibold', v ? tone : 'text-muted')}>{formatNumber(v)}</span>
          </Card>
        ))}
      </div>

      {editable ? (
        <Card className="flex flex-col gap-3 p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">{t('addTitle')}</h2>
            <p className="text-sm text-muted">{t('addLead')}</p>
          </div>
          <VariantPicker orgId={orgId} branchId={branchId} withPrice={false} goodsOnly onPick={pick} />
          {pending ? (
            <form
              className="flex flex-wrap items-end gap-3 rounded-sm bg-surface-sunken p-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await save(pending.variantId, pending.qty)) setPending(null);
              }}
            >
              <div className="min-w-0 flex-1">
                <span className="block font-medium">{pending.label}</span>
                <span className="num text-xs text-muted">
                  {pending.sku} · {t('system')}:{' '}
                  {pending.system === undefined ? '…' : pending.system === null ? '—' : formatQty(pending.system)}
                </span>
              </div>
              <Input
                id="count-new"
                aria-label={t('countedOf', { name: pending.label })}
                inputMode="decimal"
                autoComplete="off"
                className="num h-9 w-28 text-right"
                value={pending.qty}
                onChange={(e) => setPending({ ...pending, qty: e.target.value })}
              />
              <Button type="submit" size="sm" disabled={busy !== null || pending.qty.trim() === ''}>
                {busy === pending.variantId ? (
                  <LoaderCircle aria-hidden size={14} className="animate-spin motion-reduce:animate-none" />
                ) : null}
                {t('save')}
              </Button>
            </form>
          ) : null}
        </Card>
      ) : null}

      <Card className="overflow-x-auto">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          {(['all', 'diff'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => {
                setFilter(f);
                void reload(f);
              }}
              className={cn(
                'inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors',
                filter === f
                  ? 'border-primary bg-primary-soft text-primary-soft-fg'
                  : 'border-border text-muted hover:bg-surface-sunken hover:text-text',
              )}
            >
              {f === 'all' ? t('filterAll') : t('filterDiff')}
            </button>
          ))}
        </div>
        {data.items.length === 0 ? (
          <p className="px-6 py-12 text-center text-sm text-muted">
            {filter === 'diff' ? t('noDiff') : t('emptyLines')}
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{ts('product')}</th>
                <th className="w-24 px-4 py-3 text-right font-medium">{t('system')}</th>
                <th className="w-36 px-4 py-3 text-right font-medium">{t('countedQty')}</th>
                <th className="w-24 px-4 py-3 text-right font-medium">{t('diff')}</th>
                {editable ? <th className="w-12" /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">{data.items.map(row)}</tbody>
          </table>
        )}
        {data.has_more ? (
          <div className="border-t border-border p-3 text-center">
            <Button variant="ghost" size="sm" onClick={more} disabled={busy === 'more'}>
              {t('more')}
            </Button>
          </div>
        ) : null}
      </Card>

      {notice ? (
        <p role="status" className="flex items-center gap-2 rounded-sm bg-success-bg px-4 py-3 text-sm text-success">
          <CircleCheck aria-hidden size={16} />
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-center gap-2 text-sm text-danger">
          <CircleAlert aria-hidden size={16} />
          {error}
        </p>
      ) : null}

      {open ? (
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          {canCount ? (
            <Button variant="ghost" onClick={cancel} disabled={busy !== null}>
              {t('cancel')}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            {canPost ? (
              <Button onClick={post} disabled={busy !== null || data.counted === 0}>
                {busy === 'post' ? (
                  <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
                ) : null}
                {t('post')}
              </Button>
            ) : (
              <p className="text-sm text-muted">{t('postNoRight')}</p>
            )}
          </div>
        </div>
      ) : notice ? null : (
        <p className="text-sm text-muted">{t('closed')}</p>
      )}
    </div>
  );
}
