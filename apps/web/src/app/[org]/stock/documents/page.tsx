import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/features/imports';
import { getSessionContext } from '@/features/organizations/server';
import type { DocKind } from '@/features/stock';
import { listStockDocuments } from '@/features/stock/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('stock');
  return { title: t('tabs.documents') };
}

/** Орлого, зарлагын баримтууд (шинэ нь эхэндээ, 20-оор, тоолохгүй). */
export default async function StockDocumentsPage({ params, searchParams }: PageProps<'/[org]/stock/documents'>) {
  const { org: slug } = await params;
  const sp = (await searchParams) as Record<string, string | undefined>;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const t = await getTranslations('stock');
  const base = `/${slug}/stock`;
  const kind: DocKind | undefined = sp.kind === 'receipt' || sp.kind === 'issue' ? sp.kind : undefined;
  const page = Math.min(Math.max(Number.parseInt(sp.page ?? '1', 10) || 1, 1), 2000);
  const { items, hasMore } = await listStockDocuments(ctx.organization.id, { kind, page });
  const canAdjust = ctx.permissions.includes('stock.adjust') || ctx.branch_permissions.includes('stock.adjust');
  const href = (k: DocKind | undefined, p = 1) => {
    const q = new URLSearchParams();
    if (k) q.set('kind', k);
    if (p > 1) q.set('page', String(p));
    const s = q.toString();
    return `${base}/documents${s ? `?${s}` : ''}`;
  };
  const chip = (active: boolean) =>
    cn(
      'inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors',
      active
        ? 'border-primary bg-primary-soft text-primary-soft-fg'
        : 'border-border text-muted hover:bg-surface-sunken hover:text-text',
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t('doc.list')} className="flex flex-wrap gap-2">
          {([undefined, 'receipt', 'issue'] as const).map((k) => (
            <Link
              key={k ?? 'all'}
              href={href(k)}
              className={chip(kind === k)}
              aria-current={kind === k ? 'page' : undefined}
            >
              {k ? t(`doc.${k}`) : t('doc.allKinds')}
            </Link>
          ))}
        </nav>
        {canAdjust ? (
          <div className="flex flex-wrap gap-2">
            <Link href={`${base}/documents/new?kind=issue`} className={buttonClass('secondary', 'sm')}>
              <ArrowUpFromLine aria-hidden size={16} />
              {t('newIssue')}
            </Link>
            <Link href={`${base}/documents/new?kind=receipt`} className={buttonClass('primary', 'sm')}>
              <ArrowDownToLine aria-hidden size={16} />
              {t('newReceipt')}
            </Link>
          </div>
        ) : null}
      </div>

      <Card className="overflow-x-auto">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-surface-sunken text-muted">
              <FileText aria-hidden size={22} />
            </span>
            <p className="text-sm text-muted">{t('doc.emptyList')}</p>
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{t('doc.date')}</th>
                <th className="px-4 py-3 font-medium">{t('doc.items')}</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">{t('branch')}</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">{t('doc.by')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((d) => {
                const receipt = d.kind === 'receipt';
                const detail = receipt
                  ? [d.supplier, d.reference].filter(Boolean).join(' · ')
                  : d.reason
                    ? t(`doc.reasons.${d.reason}`)
                    : '';
                return (
                  <tr key={d.id} className="group hover:bg-surface-sunken">
                    <td className="num px-4 py-3 whitespace-nowrap text-muted">{d.business_date}</td>
                    <td className="px-4 py-3">
                      <Link
                        href={`${base}/documents/${d.id}`}
                        className="inline-flex items-center gap-2 font-medium text-text underline-offset-4 group-hover:underline"
                      >
                        <span
                          className={cn(
                            'inline-flex h-6 items-center rounded-full px-2 text-xs font-medium',
                            receipt ? 'bg-success-bg text-success' : 'bg-warning-bg text-warning',
                          )}
                        >
                          {t(`doc.${d.kind}`)}
                        </span>
                        {t('doc.lines', { count: d.line_count })}
                      </Link>
                      {detail ? <span className="block text-muted">{detail}</span> : null}
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      {d.branch_code} · {d.branch_name}
                    </td>
                    <td className="hidden px-4 py-3 text-muted lg:table-cell">
                      {d.by ?? '—'}
                      <span className="num block text-xs">{formatDateTime(d.created_at)}</span>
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
            <Link href={href(kind, page - 1)} className={buttonClass('ghost', 'sm')} rel="prev">
              <ChevronLeft aria-hidden size={14} />
              {t('prev')}
            </Link>
          ) : (
            <span />
          )}
          <span className="num text-sm text-muted">{t('pageN', { page })}</span>
          {hasMore ? (
            <Link href={href(kind, page + 1)} className={buttonClass('ghost', 'sm')} rel="next">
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
