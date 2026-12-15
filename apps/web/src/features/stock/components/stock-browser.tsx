'use client';
import { formatNumber } from '@retail/shared/number';
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, PackageSearch, Search, X } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button, buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { clearStockCache, fetchStockPage } from '../lib/client';
import { addDays, MIN_QUERY, SEARCH_DEBOUNCE_MS, type StockParams, stockQuery } from '../lib/params';
import type { BranchAlert, StockFilter, StockPage } from '../lib/types';
import { STOCK_FILTERS } from '../lib/types';
import { QtyValue } from './qty-cell';
import { StatusBadge } from './status-badge';

/**
 * Салбарын үлдэгдэл: салбар, төлөв, огноо сонгоход шууд; хайлт бичих явцад (300 мс, 2+ тэмдэгт).
 * Хөтчөөс Supabase руу шууд, нэг удаад нэг хүсэлт (өмнөхийг цуцална), 20 мөр, 30 сек cache, тоолохгүй.
 * Төлөвийн тоонууд stock_alerts-аас (салбар бүрт нэг мөр) — өнөөдрийнх тул огноогоор харахад нуугдана.
 */
export function StockBrowser({
  orgId,
  base,
  branches,
  alerts,
  initial,
  initialData,
  today,
  canAdjust,
}: {
  orgId: string;
  base: string;
  branches: { id: string; code: string; name: string }[];
  alerts: BranchAlert[];
  initial: StockParams;
  initialData: StockPage | null;
  today: string;
  canAdjust: boolean;
}) {
  const t = useTranslations('stock');
  const [s, setS] = useState<StockParams>(initial);
  const [q, setQ] = useState(initial.q);
  const [data, setData] = useState<StockPage>(initialData ?? { items: [], hasMore: false });
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>(initialData ? 'idle' : 'error');
  const abort = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastKey = useRef(stockQuery(initial));

  useEffect(() => {
    clearStockCache();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      abort.current?.abort();
    };
  }, []);

  const load = (next: StockParams, delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    if (next.q.length > 0 && next.q.length < MIN_QUERY) {
      abort.current?.abort();
      setStatus('idle');
      return;
    }
    const key = stockQuery(next);
    if (key === lastKey.current) return;
    timer.current = setTimeout(async () => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setStatus('loading');
      try {
        const r = await fetchStockPage(orgId, next, ctrl.signal);
        if (ctrl.signal.aborted) return;
        lastKey.current = key;
        setData(r);
        setStatus('idle');
        window.history.replaceState(null, '', `${base}${key}`);
      } catch {
        if (!ctrl.signal.aborted) setStatus('error');
      }
    }, delay);
  };

  /** Шүүлтүүрийг шууд харуулж (сонгосон утга хоцрохгүй), өгөгдлийг араас нь ачаална. */
  const apply = (next: StockParams, delay = 0) => {
    setS(next);
    load(next, delay);
  };
  const set = (patch: Partial<StockParams>) => apply({ ...s, q: q.trim(), page: 1, ...patch });

  const alert = alerts.find((a) => a.branch_id === s.branchId);
  const counts: Partial<Record<StockFilter, number>> = alert
    ? {
        attention: alert.low + alert.out + alert.negative,
        low: alert.low,
        out: alert.out,
        negative: alert.negative,
        nodata: alert.tracked - alert.with_data,
      }
    : {};
  const tooShort = q.trim().length > 0 && q.trim().length < MIN_QUERY;
  const filtered = !!(s.q || s.status !== 'all');
  const minDate = addDays(today, -366);

  return (
    <div className="flex flex-col gap-4">
      {canAdjust ? (
        <div className="-mt-2 flex flex-wrap justify-end gap-2">
          <Link
            href={`${base}/documents/new?kind=issue&branch=${s.branchId}`}
            className={buttonClass('secondary', 'sm')}
          >
            <ArrowUpFromLine aria-hidden size={16} />
            {t('newIssue')}
          </Link>
          <Link
            href={`${base}/documents/new?kind=receipt&branch=${s.branchId}`}
            className={buttonClass('primary', 'sm')}
          >
            <ArrowDownToLine aria-hidden size={16} />
            {t('newReceipt')}
          </Link>
        </div>
      ) : null}
      <search className="flex flex-col gap-2">
        <form
          className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_minmax(0,11rem)]"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: q.trim() });
          }}
        >
          <Select aria-label={t('branch')} value={s.branchId} onChange={(e) => set({ branchId: e.target.value })}>
            {branches.map((b) => {
              const a = alerts.find((x) => x.branch_id === b.id);
              const n = a ? a.low + a.out + a.negative : 0;
              return (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                  {n ? ` (${formatNumber(n)})` : ''}
                </option>
              );
            })}
          </Select>
          <div className="relative">
            <Search
              aria-hidden
              size={16}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
            />
            <Input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                apply({ ...s, q: e.target.value.trim(), page: 1 }, SEARCH_DEBOUNCE_MS);
              }}
              aria-label={t('search')}
              aria-describedby={tooShort ? 'stock-search-hint' : undefined}
              placeholder={t('searchPlaceholder')}
              maxLength={100}
              autoComplete="off"
              className="pl-9"
            />
          </div>
          <div className="relative">
            <Input
              type="date"
              aria-label={t('asOf')}
              title={t('asOfHint')}
              value={s.asOf ?? ''}
              min={minDate}
              max={today}
              onChange={(e) => {
                const v = e.target.value;
                set({ asOf: v && v < today ? v : undefined });
              }}
              className="num"
            />
          </div>
        </form>
        <p id="stock-search-hint" className="text-sm text-muted empty:hidden" aria-live="polite">
          {status === 'error' ? (
            <span className="text-danger">{t('searchFailed')}</span>
          ) : tooShort ? (
            t('searchMinChars')
          ) : null}
        </p>
      </search>

      <div className="flex flex-wrap items-center gap-2">
        {STOCK_FILTERS.map((f) => {
          const n = s.asOf ? undefined : counts[f];
          const active = s.status === f;
          return (
            <button
              key={f}
              type="button"
              aria-pressed={active}
              onClick={() => set({ status: f })}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors',
                active
                  ? 'border-primary bg-primary-soft text-primary-soft-fg'
                  : 'border-border text-muted hover:bg-surface-sunken hover:text-text',
              )}
            >
              {t(`filters.${f}`)}
              {n ? <span className="num text-xs font-medium">{formatNumber(n)}</span> : null}
            </button>
          );
        })}
        {s.asOf ? (
          <span className="inline-flex h-8 items-center gap-1 rounded-full bg-info-bg pr-1 pl-3 text-sm text-info">
            {t('asOfShowing', { date: s.asOf })}
            <button
              type="button"
              onClick={() => set({ asOf: undefined })}
              aria-label={t('asOfToday')}
              className="flex size-6 items-center justify-center rounded-full hover:bg-surface"
            >
              <X aria-hidden size={14} />
            </button>
          </span>
        ) : null}
      </div>

      <Card
        className={cn('overflow-x-auto transition-opacity', status === 'loading' && 'opacity-60')}
        aria-busy={status === 'loading'}
      >
        {data.items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-surface-sunken text-muted">
              <PackageSearch aria-hidden size={22} />
            </span>
            <p className="text-base font-medium">{filtered ? t('emptyFiltered') : t('emptyTitle')}</p>
            {!filtered ? <p className="max-w-sm text-sm text-muted">{t('emptyLead')}</p> : null}
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{t('product')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('qty')}</th>
                <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">{t('min')}</th>
                <th className="px-4 py-3 text-right font-medium">
                  <span className="sr-only">{t('filters.all')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.items.map((r) => (
                <tr key={r.variant_id} className="group hover:bg-surface-sunken">
                  <td className="px-4 py-3">
                    <Link
                      href={`${base}/items/${r.variant_id}?branch=${s.branchId}`}
                      className="font-medium text-text underline-offset-4 group-hover:underline"
                    >
                      {r.product_name}
                      {r.variant_name ? <span className="font-normal text-muted"> · {r.variant_name}</span> : null}
                    </Link>
                    <span className="num block text-muted">{r.sku}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <QtyValue qty={r.qty} unit={r.unit} />
                  </td>
                  <td className="num hidden px-4 py-3 text-right text-muted sm:table-cell">
                    {r.min_qty == null ? t('noMin') : <QtyValue qty={r.min_qty} />}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {s.page > 1 || data.hasMore ? (
        <nav aria-label={t('pageN', { page: s.page })} className="flex items-center justify-between gap-3">
          {s.page > 1 ? (
            <Button variant="ghost" size="sm" onClick={() => apply({ ...s, page: s.page - 1 })}>
              <ChevronLeft aria-hidden size={14} />
              {t('prev')}
            </Button>
          ) : (
            <span />
          )}
          <span className="num text-sm text-muted">{t('pageN', { page: s.page })}</span>
          {data.hasMore ? (
            <Button variant="ghost" size="sm" onClick={() => apply({ ...s, page: s.page + 1 })}>
              {t('next')}
              <ChevronRight aria-hidden size={14} />
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
