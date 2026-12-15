import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/features/imports';
import { getSessionContext } from '@/features/organizations/server';
import { formatQty } from '@/features/stock';
import { getStockDocument } from '@/features/stock/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('stock');
  return { title: t('tabs.documents') };
}

/** Нэг баримт: толгой ба мөрүүд. Өртөг харуулахгүй. */
export default async function StockDocumentPage({ params }: PageProps<'/[org]/stock/documents/[docId]'>) {
  const { org: slug, docId } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const doc = /^[0-9a-f-]{36}$/i.test(docId) ? await getStockDocument(ctx.organization.id, docId) : null;
  if (!doc) notFound();
  const t = await getTranslations('stock');
  const base = `/${slug}/stock`;
  const receipt = doc.kind === 'receipt';
  const facts: [string, string][] = [
    [t('branch'), `${doc.branch_code} · ${doc.branch_name}`],
    [t('doc.date'), doc.business_date],
    ...(receipt
      ? ([
          [t('doc.supplier'), doc.supplier ?? '—'],
          [t('doc.reference'), doc.reference ?? '—'],
        ] as [string, string][])
      : ([[t('doc.reason'), doc.reason ? t(`doc.reasons.${doc.reason}`) : '—']] as [string, string][])),
    [t('doc.by'), `${doc.by ?? '—'} · ${formatDateTime(doc.created_at)}`],
  ];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link
          href={`${base}/documents`}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-text"
        >
          <ChevronLeft aria-hidden size={16} />
          {t('doc.back')}
        </Link>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <span
            className={cn(
              'inline-flex h-6 items-center rounded-full px-2 text-xs font-medium',
              receipt ? 'bg-success-bg text-success' : 'bg-warning-bg text-warning',
            )}
          >
            {t(`doc.${doc.kind}`)}
          </span>
          {t('doc.lines', { count: doc.line_count })}
        </h2>
      </div>
      <Card className="p-5">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {facts.map(([k, v]) => (
            <div key={k} className="flex flex-col gap-0.5">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="text-sm">{v}</dd>
            </div>
          ))}
          {doc.note ? (
            <div className="flex flex-col gap-0.5 sm:col-span-2">
              <dt className="text-sm text-muted">{t('doc.note')}</dt>
              <dd className="text-sm whitespace-pre-line">{doc.note}</dd>
            </div>
          ) : null}
        </dl>
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-muted">
            <tr>
              <th className="w-12 px-4 py-3 font-medium">#</th>
              <th className="px-4 py-3 font-medium">{t('product')}</th>
              <th className="px-4 py-3 text-right font-medium">{t('doc.qty')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {doc.lines.map((l) => (
              <tr key={l.line} className="group hover:bg-surface-sunken">
                <td className="num px-4 py-3 text-muted">{l.line}</td>
                <td className="px-4 py-3">
                  <Link
                    href={`${base}/items/${l.variant_id}?branch=${doc.branch_id}`}
                    className="font-medium text-text underline-offset-4 group-hover:underline"
                  >
                    {l.product_name}
                    {l.variant_name ? <span className="font-normal text-muted"> · {l.variant_name}</span> : null}
                  </Link>
                  <span className="num block text-muted">{l.sku}</span>
                </td>
                <td className={cn('num px-4 py-3 text-right font-medium', receipt ? 'text-success' : 'text-danger')}>
                  {receipt ? '+' : '−'}
                  {formatQty(l.qty)}
                  <span className="ml-1 font-normal text-muted">{l.unit}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
