import { formatMoney, fromDecimalString } from '@retail/shared/money';
import { ChevronLeft, ChevronRight, Package, Plus, Search, Settings2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { Button, buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { flattenTree } from '@/features/catalog';
import { listBrands, listCategories, searchProducts } from '@/features/catalog/server';
import { getSessionContext } from '@/features/organizations/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('catalog');
  return { title: t('title') };
}

const uuidOrUndef = (v: string | undefined) => (v && z.uuid().safeParse(v).success ? v : undefined);
const money = (v: string | number | null) =>
  v === null ? null : formatMoney(fromDecimalString(typeof v === 'number' ? v.toFixed(2) : v));

/**
 * Бараа: хайлт (кирилл/латин галиг, SKU, бар код), ангилал/брэндээр шүүх, 50-аар хуудаслана.
 * Хайлт GET маягт — JS-гүй ажиллана, URL-аар хуваалцаж болно. Тоолох асуулга хийхгүй.
 */
export default async function ProductsPage({ params, searchParams }: PageProps<'/[org]/products'>) {
  const { org: slug } = await params;
  const sp = (await searchParams) as {
    q?: string;
    category?: string;
    brand?: string;
    archived?: string;
    page?: string;
  };
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const orgId = ctx.organization.id;
  const canManage = ctx.permissions.includes('catalog.manage');

  const q = (sp.q ?? '').trim().slice(0, 100);
  const categoryId = uuidOrUndef(sp.category);
  const brandId = uuidOrUndef(sp.brand);
  const archived = sp.archived === '1';
  const page = Math.min(Math.max(Number.parseInt(sp.page ?? '1', 10) || 1, 1), 2000);

  const [t, categories, brands, result] = await Promise.all([
    getTranslations(),
    listCategories(orgId),
    listBrands(orgId),
    searchProducts(orgId, { q, categoryId, brandId, archived, page }),
  ]);
  const tree = flattenTree(categories);
  const catPath = new Map(tree.map((c) => [c.id, c.path]));
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const filtered = !!(q || categoryId || brandId || archived || page > 1);

  const base = `/${slug}/products`;
  const href = (next: Partial<{ q: string; category: string; brand: string; archived: boolean; page: number }>) => {
    const s = { q, category: categoryId, brand: brandId, archived, page: 1, ...next };
    const p = new URLSearchParams();
    if (s.q) p.set('q', s.q);
    if (s.category) p.set('category', s.category);
    if (s.brand) p.set('brand', s.brand);
    if (s.archived) p.set('archived', '1');
    if (s.page > 1) p.set('page', String(s.page));
    const str = p.toString();
    return str ? `${base}?${str}` : base;
  };
  const chip = (active: boolean) =>
    cn(
      'inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors',
      active
        ? 'border-primary bg-primary-soft text-primary-soft-fg'
        : 'border-border text-muted hover:bg-surface-sunken hover:text-text',
    );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">{t('catalog.title')}</h1>
          <p className="text-base text-muted">{t('catalog.lead')}</p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Link href={`${base}/setup`} className={buttonClass('secondary')}>
              <Settings2 aria-hidden size={16} />
              {t('catalog.setup.title')}
            </Link>
            <Link href={`${base}/new`} className={buttonClass('primary')}>
              <Plus aria-hidden size={16} />
              {t('catalog.new')}
            </Link>
          </div>
        ) : null}
      </div>

      <search>
        <form action={base} method="get" className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search
              aria-hidden
              size={16}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
            />
            <Input
              type="search"
              name="q"
              defaultValue={q}
              aria-label={t('catalog.search')}
              placeholder={t('catalog.searchPlaceholder')}
              maxLength={100}
              autoComplete="off"
              className="pl-9"
            />
          </div>
          {tree.length > 0 ? (
            <Select
              name="category"
              defaultValue={categoryId ?? ''}
              aria-label={t('catalog.category')}
              className="sm:w-52"
            >
              <option value="">{t('catalog.allCategories')}</option>
              {tree
                .filter((c) => !c.archived_at)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {`${' '.repeat(c.depth)}${c.name}`}
                  </option>
                ))}
            </Select>
          ) : null}
          {brands.some((b) => !b.archived_at) ? (
            <Select name="brand" defaultValue={brandId ?? ''} aria-label={t('catalog.brand')} className="sm:w-44">
              <option value="">{t('catalog.allBrands')}</option>
              {brands
                .filter((b) => !b.archived_at)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </Select>
          ) : null}
          {archived ? <input type="hidden" name="archived" value="1" /> : null}
          <Button type="submit" variant="secondary">
            {t('catalog.searchButton')}
          </Button>
        </form>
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
        {q || categoryId || brandId ? (
          <Link
            href={href({ q: '', category: '', brand: '' })}
            className="inline-flex h-8 items-center px-2 text-sm text-muted underline-offset-4 hover:text-text hover:underline"
          >
            {t('catalog.clearFilters')}
          </Link>
        ) : null}
      </nav>

      <Card className="overflow-x-auto">
        {result.items.length === 0 ? (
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
              {result.items.map((p) => {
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
                      {[
                        p.category_id ? catPath.get(p.category_id) : null,
                        p.brand_id ? brandName.get(p.brand_id) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="num px-4 py-3 text-right">{p.variant_count}</td>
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

      {page > 1 || result.hasMore ? (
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
          {result.hasMore ? (
            <Link href={href({ page: page + 1 })} className={buttonClass('ghost', 'sm')} rel="next">
              {t('catalog.next')}
              <ChevronRight aria-hidden size={14} />
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
