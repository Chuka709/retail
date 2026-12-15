'use client';
import { formatMoney, fromDecimalString } from '@retail/shared/money';
import { formatNumber } from '@retail/shared/number';
import { ChevronLeft, ChevronRight, Package, Search } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { type ListParams, listQuery, MIN_QUERY, SEARCH_DEBOUNCE_MS } from '../lib/list-params';
import { clearSearchCache, searchProductsLive } from '../lib/search-client';
import type { ProductListItem } from '../server/queries';

type Option = { id: string; label: string };
type Data = { items: ProductListItem[]; hasMore: boolean };

const money = (v: string | number | null) =>
  v === null ? null : formatMoney(fromDecimalString(typeof v === 'number' ? v.toFixed(2) : v));

/**
 * Барааны жагсаалт: бичих явцад хайна (300 мс хүлээж, 2+ тэмдэгтээс), ангилал/брэнд сонгоход шууд шүүнэ.
 * Free plan-д ачаалал бага: хөтчөөс Supabase руу шууд (Vercel функцгүй), нэг удаад нэг хүсэлт
 * (өмнөхийг цуцална), 20 мөр, 30 сек cache, тоолох асуулгагүй.
 * Хуудсыг дахин ачаалахгүй тул талбараас курсор алга болохгүй; URL-ыг шинэчилж хуваалцаж болно.
 * JS-гүй үед маягт энгийн GET-ээр ажиллана.
 */
export function ProductBrowser({
  orgId,
  base,
  initial,
  initialData,
  categories,
  brands,
  catPath,
  brandName,
  canManage,
}: {
  orgId: string;
  base: string;
  initial: ListParams;
  initialData: Data;
  categories: Option[];
  brands: Option[];
  catPath: Record<string, string>;
  brandName: Record<string, string>;
  canManage: boolean;
}) {
  const t = useTranslations();
  const [q, setQ] = useState(initial.q);
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [brandId, setBrandId] = useState(initial.brandId);
  const [data, setData] = useState(initialData);
  const [page, setPage] = useState(initial.page);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [announce, setAnnounce] = useState('');
  const archived = initial.archived;

  const abort = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastKey = useRef(listQuery({ ...initial, page: 1 }));

  const run = (next: { q: string; categoryId: string | undefined; brandId: string | undefined }, delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    const term = next.q.trim();
    if (term.length > 0 && term.length < MIN_QUERY) {
      abort.current?.abort();
      setStatus('idle');
      return;
    }
    const params = { q: term, categoryId: next.categoryId, brandId: next.brandId, archived, page: 1 };
    const key = listQuery(params);
    if (key === lastKey.current && page === 1) return;
    timer.current = setTimeout(async () => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setStatus('loading');
      try {
        const json = await searchProductsLive(orgId, params, ctrl.signal);
        if (ctrl.signal.aborted) return;
        lastKey.current = key;
        setData(json);
        setPage(1);
        setStatus('idle');
        setAnnounce(t('catalog.resultsCount', { count: json.items.length }));
        window.history.replaceState(null, '', `${base}${key}`);
      } catch {
        if (!ctrl.signal.aborted) setStatus('error');
      }
    }, delay);
  };

  useEffect(() => {
    // Сервер шинэ өгөгдлөөр зурсан: хуучин хадгалсан хариуг хаяна (бараа нэмж, засаад буцсан байж болно).
    clearSearchCache();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      abort.current?.abort();
    };
  }, []);

  const term = q.trim();
  const tooShort = term.length > 0 && term.length < MIN_QUERY;
  const current = { q: term, categoryId, brandId, archived };
  const href = (next: Partial<ListParams>) => `${base}${listQuery({ ...current, page: 1, ...next })}`;
  const filtered = !!(term || categoryId || brandId || archived || page > 1);
  const chip = (active: boolean) =>
    cn(
      'inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors',
      active
        ? 'border-primary bg-primary-soft text-primary-soft-fg'
        : 'border-border text-muted hover:bg-surface-sunken hover:text-text',
    );

  return (
    <>
      <search>
        <form
          action={base}
          method="get"
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            // Enter (бар код уншигч мөн Enter дардаг): хүлээлгүй шууд хайна.
            e.preventDefault();
            run({ q, categoryId, brandId }, 0);
          }}
        >
          <div className="relative flex-1">
            <Search
              aria-hidden
              size={16}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
            />
            <Input
              type="search"
              name="q"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                run({ q: e.target.value, categoryId, brandId }, SEARCH_DEBOUNCE_MS);
              }}
              aria-label={t('catalog.search')}
              aria-describedby={tooShort ? 'product-search-hint' : undefined}
              placeholder={t('catalog.searchPlaceholder')}
              maxLength={100}
              autoComplete="off"
              className="pl-9"
            />
          </div>
          {categories.length > 0 ? (
            <Select
              name="category"
              value={categoryId ?? ''}
              onChange={(e) => {
                const v = e.target.value || undefined;
                setCategoryId(v);
                run({ q, categoryId: v, brandId }, 0);
              }}
              aria-label={t('catalog.category')}
              className="sm:w-52"
            >
              <option value="">{t('catalog.allCategories')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          ) : null}
          {brands.length > 0 ? (
            <Select
              name="brand"
              value={brandId ?? ''}
              onChange={(e) => {
                const v = e.target.value || undefined;
                setBrandId(v);
                run({ q, categoryId, brandId: v }, 0);
              }}
              aria-label={t('catalog.brand')}
              className="sm:w-44"
            >
              <option value="">{t('catalog.allBrands')}</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </Select>
          ) : null}
          {archived ? <input type="hidden" name="archived" value="1" /> : null}
        </form>
        <p id="product-search-hint" className="mt-1.5 text-sm text-muted empty:hidden" aria-live="polite">
          {status === 'error' ? (
            <span className="text-danger">{t('catalog.searchFailed')}</span>
          ) : tooShort ? (
            t('catalog.searchMinChars')
          ) : null}
        </p>
        <p className="sr-only" aria-live="polite">
          {announce}
        </p>
      </search>

      <nav aria-label={t('catalog.filter')} className="-mt-3 flex flex-wrap gap-2">
        <Link
          href={href({ archived: false })}
          className={chip(!archived)}
          aria-current={!archived ? 'page' : undefined}
        >
          {t('catalog.active')}
        </Link>
        <Link href={href({ archived: true })} className={chip(archived)} aria-current={archived ? 'page' : undefined}>
          {t('catalog.archivedFilter')}
        </Link>
        {term || categoryId || brandId ? (
          <button
            type="button"
            onClick={() => {
              setQ('');
              setCategoryId(undefined);
              setBrandId(undefined);
              run({ q: '', categoryId: undefined, brandId: undefined }, 0);
            }}
            className="inline-flex h-8 items-center px-2 text-sm text-muted underline-offset-4 hover:text-text hover:underline"
          >
            {t('catalog.clearFilters')}
          </button>
        ) : null}
      </nav>

      <Card
        className={cn('overflow-x-auto transition-opacity', status === 'loading' && 'opacity-60')}
        aria-busy={status === 'loading'}
      >
        {data.items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-surface-sunken text-muted">
              <Package aria-hidden size={22} />
            </span>
            <p className="text-base font-medium">{filtered ? t('catalog.emptyFiltered') : t('catalog.emptyTitle')}</p>
            {!filtered ? (
              <p className="max-w-sm text-sm text-muted">
                {canManage ? t('catalog.emptyLead') : t('catalog.emptyReadOnly')}
              </p>
            ) : null}
            {!filtered && canManage ? (
              <Link href={`${base}/new`} className={buttonClass('secondary', 'sm')}>
                {t('catalog.new')}
              </Link>
            ) : null}
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{t('catalog.name')}</th>
                <th className="px-4 py-3 font-medium">{t('catalog.category')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('catalog.variants')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('catalog.price')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.items.map((p) => {
                const min = money(p.price_min);
                const max = money(p.price_max);
                const codes = [p.sku, p.barcode].filter(Boolean).join(' · ');
                return (
                  <tr key={p.id} className="group hover:bg-surface-sunken">
                    <td className="px-4 py-3">
                      <Link
                        href={`${base}/${p.id}`}
                        className="font-medium text-text underline-offset-4 group-hover:underline"
                      >
                        {p.name}
                      </Link>
                      <span className="num block text-muted">
                        {[codes, p.kind === 'service' ? t('catalog.kinds.service') : null].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {[p.category_id ? catPath[p.category_id] : null, p.brand_id ? brandName[p.brand_id] : null]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="num px-4 py-3 text-right">{formatNumber(p.variant_count)}</td>
                    <td className="num px-4 py-3 text-right whitespace-nowrap">
                      {min === null ? (
                        <span className="text-muted">{t('catalog.noPrice')}</span>
                      ) : min === max ? (
                        min
                      ) : (
                        `${min} – ${max}`
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {page > 1 || data.hasMore ? (
        <nav aria-label={t('catalog.pages')} className="flex items-center justify-between gap-3">
          {page > 1 ? (
            <Link href={href({ page: page - 1 })} className={buttonClass('ghost', 'sm')} rel="prev">
              <ChevronLeft aria-hidden size={14} />
              {t('catalog.prev')}
            </Link>
          ) : (
            <span />
          )}
          <span className="num text-sm text-muted">{t('catalog.pageN', { page })}</span>
          {data.hasMore ? (
            <Link href={href({ page: page + 1 })} className={buttonClass('ghost', 'sm')} rel="next">
              {t('catalog.next')}
              <ChevronRight aria-hidden size={14} />
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </>
  );
}
