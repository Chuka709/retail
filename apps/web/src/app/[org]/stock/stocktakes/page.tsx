import { ChevronLeft, ChevronRight, ClipboardList } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/features/imports';
import { getSessionContext } from '@/features/organizations/server';
import { StocktakeStart } from '@/features/stock';
import { listStocktakes } from '@/features/stock/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('stock');
  return { title: t('tabs.stocktakes') };
}

const TONE: Record<string, string> = {
  counting: 'bg-info-bg text-info',
  draft: 'bg-info-bg text-info',
  review: 'bg-info-bg text-info',
  posted: 'bg-success-bg text-success',
  cancelled: 'bg-surface-sunken text-muted',
};

/** Тооллогууд: эхлэх (stock.count), жагсаалт. Нээлттэй тооллого эхэндээ. */
export default async function StocktakesPage({ params, searchParams }: PageProps<'/[org]/stock/stocktakes'>) {
  const { org: slug } = await params;
  const sp = (await searchParams) as Record<string, string | undefined>;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const t = await getTranslations('stock');
  const base = `/${slug}/stock`;
  const page = Math.min(Math.max(Number.parseInt(sp.page ?? '1', 10) || 1, 1), 2000);
  const { items, hasMore } = await listStocktakes(ctx.organization.id, page);
  const canCount = ctx.permissions.includes('stock.count') || ctx.branch_permissions.includes('stock.count');
  const href = (p: number) => `${base}/stocktakes${p > 1 ? `?page=${p}` : ''}`;

  return (
    <div className="flex flex-col gap-4">
      {canCount && ctx.branches.length ? (
        <StocktakeStart orgId={ctx.organization.id} base={base} branches={ctx.branches} />
      ) : !canCount ? (
        <p role="status" className="rounded-md bg-warning-bg px-4 py-3 text-sm">
          {t('take.needCount')}
        </p>
      ) : null}

      <Card className="overflow-x-auto">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-surface-sunken text-muted">
              <ClipboardList aria-hidden size={22} />
            </span>
            <p className="text-sm text-muted">{t('take.emptyList')}</p>
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{t('take.started')}</th>
                <th className="px-4 py-3 font-medium">{t('branch')}</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">{t('doc.by')}</th>
                <th className="px-4 py-3 text-right font-medium">
                  <span className="sr-only">{t('take.title')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((s) => {
                const open = s.status === 'counting' || s.status === 'draft' || s.status === 'review';
                return (
                  <tr key={s.id} className="group hover:bg-surface-sunken">
                    <td className="px-4 py-3">
                      <Link
                        href={`${base}/stocktakes/${s.id}`}
                        className="num font-medium text-text underline-offset-4 group-hover:underline"
                      >
                        {formatDateTime(s.created_at)}
                      </Link>
                      <span className="block text-muted">
                        {[t('take.counted', { count: s.counted ?? 0 }), s.note].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {s.branch_code} · {s.branch_name}
                    </td>
                    <td className="hidden px-4 py-3 text-muted md:table-cell">{s.by ?? '—'}</td>
                    <td className="px-4 py-3 text-right">
                      {open ? (
                        <Link href={`${base}/stocktakes/${s.id}`} className={buttonClass('secondary', 'sm')}>
                          {t('take.continue')}
                        </Link>
                      ) : (
                        <span
                          className={cn(
                            'inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium',
                            TONE[s.status],
                          )}
                        >
                          {t(`take.statuses.${s.status}`)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {page > 1 || hasMore ? (
        <nav aria-label={t('pageN', { page })} className="flex items-center justify-between gap-3">
          {page > 1 ? (
            <Link href={href(page - 1)} className={buttonClass('ghost', 'sm')} rel="prev">
              <ChevronLeft aria-hidden size={14} />
              {t('prev')}
            </Link>
          ) : (
            <span />
          )}
          <span className="num text-sm text-muted">{t('pageN', { page })}</span>
          {hasMore ? (
            <Link href={href(page + 1)} className={buttonClass('ghost', 'sm')} rel="next">
              {t('next')}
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
