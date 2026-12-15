import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/features/imports';
import { getSessionContext } from '@/features/organizations/server';
import { MinQtyEditor, QtyValue, StatusBadge, signedQty } from '@/features/stock';
import { getVariantStock } from '@/features/stock/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('stock');
  return { title: t('title') };
}

const UUID = /^[0-9a-f-]{36}$/i;

/** Нэг бараа: салбар бүрийн үлдэгдэл, доод хэмжээ (stock.settings), сонгосон салбарын хөдөлгөөний түүх. */
export default async function StockItemPage({ params, searchParams }: PageProps<'/[org]/stock/items/[variantId]'>) {
  const { org: slug, variantId } = await params;
  const sp = (await searchParams) as Record<string, string | undefined>;
  const ctx = await getSessionContext(slug);
  if (!ctx || !UUID.test(variantId)) notFound();
  const orgId = ctx.organization.id;
  const branchId = sp.branch && UUID.test(sp.branch) ? sp.branch : undefined;
  const v = await getVariantStock(orgId, variantId, branchId);
  if (!v) notFound();
  const t = await getTranslations('stock');
  const base = `/${slug}/stock`;
  const branch = v.branches.find((b) => b.branch_id === branchId);
  const settable = v.branches.filter((b) => b.can_settings);
  const docHref = (h: { source_type: string; source_id: string }) =>
    h.source_type === 'receipt' || h.source_type === 'issue'
      ? `${base}/documents/${h.source_id}`
      : h.source_type === 'stocktake'
        ? `${base}/stocktakes/${h.source_id}`
        : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link
          href={`${base}${branchId ? `?branch=${branchId}` : ''}`}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-text"
        >
          <ChevronLeft aria-hidden size={16} />
          {t('item.back')}
        </Link>
        <h2 className="text-lg font-semibold">
          {v.product_name}
          {v.variant_name ? <span className="font-normal text-muted"> · {v.variant_name}</span> : null}
        </h2>
        <p className="num text-sm text-muted">
          {v.sku} · {v.unit}
        </p>
      </div>

      {!v.track_stock ? (
        <p role="status" className="rounded-md bg-info-bg px-4 py-3 text-sm text-info">
          {t('item.notTracked')}
        </p>
      ) : null}

      <Card className="overflow-x-auto">
        <h3 className="border-b border-border px-4 py-3 text-base font-semibold">{t('item.branches')}</h3>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">{t('branch')}</th>
              <th className="px-4 py-3 text-right font-medium">{t('qty')}</th>
              <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">{t('min')}</th>
              <th className="px-4 py-3 text-right font-medium">
                <span className="sr-only">{t('filters.all')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {v.branches.map((b) => (
              <tr
                key={b.branch_id}
                className={cn('group hover:bg-surface-sunken', b.branch_id === branchId && 'bg-primary-soft')}
              >
                <td className="px-4 py-3">
                  <Link
                    href={`${base}/items/${v.variant_id}?branch=${b.branch_id}`}
                    aria-current={b.branch_id === branchId ? 'true' : undefined}
                    className="font-medium text-text underline-offset-4 group-hover:underline"
                  >
                    {b.code} · {b.name}
                  </Link>
                </td>
                <td className="px-4 py-3 text-right">
                  <QtyValue qty={b.qty} unit={v.unit} />
                </td>
                <td className="num hidden px-4 py-3 text-right text-muted sm:table-cell">
                  {b.min_qty == null ? t('noMin') : <QtyValue qty={b.min_qty} />}
                </td>
                <td className="px-4 py-3 text-right">
                  <StatusBadge status={b.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {settable.length && v.track_stock ? (
        <MinQtyEditor
          orgId={orgId}
          variantId={v.variant_id}
          rows={settable.map((b) => ({
            branch_id: b.branch_id,
            code: b.code,
            name: b.name,
            min_qty: b.min_qty,
            reorder_qty: b.reorder_qty,
          }))}
          initialBranchId={branchId}
        />
      ) : null}

      <Card className="overflow-x-auto">
        <div className="flex flex-col gap-0.5 border-b border-border px-4 py-3">
          <h3 className="text-base font-semibold">
            {t('item.history')}
            {branch ? <span className="font-normal text-muted"> · {branch.code}</span> : null}
          </h3>
          <p className="text-sm text-muted">{branch ? t('item.historyLead') : t('item.pickBranch')}</p>
        </div>
        {!branch ? null : v.history.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-muted">{t('item.noHistory')}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{t('item.date')}</th>
                <th className="px-4 py-3 font-medium">{t('item.type')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('item.change')}</th>
                <th className="px-4 py-3 text-right font-medium">{t('item.balanceAfter')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {v.history.map((h) => {
                const href = docHref(h);
                const detail = [h.reason ? t(`doc.reasons.${h.reason}`) : null, h.supplier, h.reference, h.note, h.by]
                  .filter(Boolean)
                  .join(' · ');
                const label = t(`item.types.${h.type}`);
                return (
                  <tr key={h.id}>
                    <td className="num px-4 py-3 whitespace-nowrap">
                      {h.business_date}
                      <span className="block text-xs text-muted">{formatDateTime(h.occurred_at)}</span>
                    </td>
                    <td className="px-4 py-3">
                      {href ? (
                        <Link href={href} className="font-medium text-text underline-offset-4 hover:underline">
                          {label}
                        </Link>
                      ) : (
                        <span className="font-medium">{label}</span>
                      )}
                      {detail ? <span className="block text-muted">{detail}</span> : null}
                    </td>
                    <td
                      className={cn(
                        'num px-4 py-3 text-right font-medium',
                        String(h.qty).startsWith('-') ? 'text-danger' : 'text-success',
                      )}
                    >
                      {signedQty(h.qty)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <QtyValue qty={h.balance_after} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
