import { IMPORT_ENTITIES } from '@retail/shared/import';
import { formatNumber } from '@retail/shared/number';
import { Boxes, ChevronRight, ClipboardList, FileSpreadsheet, Package, Receipt, TrendingUp } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/features/imports';
import { listBatches } from '@/features/imports/server';
import { getSessionContext } from '@/features/organizations/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('imports');
  return { title: t('title') };
}

const ENTITY_ICON = { products: Package, stock: Boxes, sales: TrendingUp } as const;
const STATUS_TONE: Record<string, string> = {
  committed: 'bg-success-bg',
  validated: 'bg-info-bg',
  parsing: 'bg-warning-bg',
  committing: 'bg-warning-bg',
  failed: 'bg-danger-bg',
  rolled_back: 'bg-surface-sunken',
  uploaded: 'bg-surface-sunken',
};

/**
 * Импорт ба гар оруулга: файлаас (бараа, үлдэгдэл, борлуулалт), гараар (борлуулалт, үлдэгдэл),
 * сүүлийн 30 импорт. Харагдах хэсэг эрхээс хамаарна: imports.manage / sales.create / stock.adjust.
 */
export default async function ImportsPage({ params }: PageProps<'/[org]/imports'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const all = [...ctx.permissions, ...ctx.branch_permissions];
  const canImport = ctx.permissions.includes('imports.manage');
  const canSale = all.includes('sales.create');
  const canStock = all.includes('stock.adjust');
  const [t, batches] = await Promise.all([
    getTranslations('imports'),
    canImport ? listBatches(ctx.organization.id) : Promise.resolve([]),
  ]);
  const base = `/${slug}/imports`;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <p className="text-base text-muted">{t('lead')}</p>
      </div>

      {canImport ? (
        <section aria-labelledby="from-file" className="flex flex-col gap-3">
          <h2 id="from-file" className="text-base font-semibold">
            {t('fromFile')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {IMPORT_ENTITIES.map((e) => {
              const Icon = ENTITY_ICON[e];
              return (
                <EntryCard
                  key={e}
                  href={`${base}/new?entity=${e}`}
                  Icon={Icon}
                  title={t(`entity.${e}`)}
                  lead={t(`entityLead.${e}`)}
                />
              );
            })}
          </div>
        </section>
      ) : null}

      <section aria-labelledby="by-hand" className="flex flex-col gap-3">
        <h2 id="by-hand" className="text-base font-semibold">
          {t('byHand')}
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <EntryCard
            href={`${base}/manual/sale`}
            Icon={Receipt}
            title={t('manualSale')}
            lead={canSale ? t('manualSaleLead') : t('needRole.sale')}
            muted={!canSale}
          />
          <EntryCard
            href={`${base}/manual/stock`}
            Icon={ClipboardList}
            title={t('manualStock')}
            lead={canStock ? t('manualStockLead') : t('needRole.stock')}
            muted={!canStock}
          />
        </div>
      </section>

      {canImport ? (
        <section aria-labelledby="history" className="flex flex-col gap-3">
          <h2 id="history" className="text-base font-semibold">
            {t('history')}
          </h2>
          <Card className="overflow-x-auto">
            {batches.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                <span className="flex size-12 items-center justify-center rounded-full bg-surface-sunken text-muted">
                  <FileSpreadsheet aria-hidden size={22} />
                </span>
                <p className="text-base font-medium">{t('historyEmpty')}</p>
                <p className="max-w-sm text-sm text-muted">{t('historyEmptyLead')}</p>
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t('table.date')}</th>
                    <th className="px-4 py-3 font-medium">{t('table.kind')}</th>
                    <th className="px-4 py-3 font-medium">{t('table.file')}</th>
                    <th className="px-4 py-3 text-right font-medium">{t('table.rows')}</th>
                    <th className="px-4 py-3 font-medium">{t('table.status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {batches.map((b) => (
                    <tr key={b.id} className="group hover:bg-surface-sunken">
                      <td className="num px-4 py-3 whitespace-nowrap text-muted">{formatDateTime(b.created_at)}</td>
                      <td className="px-4 py-3">{t(`entity.${b.entity}`)}</td>
                      <td className="max-w-72 truncate px-4 py-3">
                        <Link
                          href={`${base}/${b.id}`}
                          className="font-medium text-text underline-offset-4 group-hover:underline"
                        >
                          {b.file_name || t('noFileName')}
                        </Link>
                      </td>
                      <td className="num px-4 py-3 text-right">{formatNumber(b.total_rows)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium',
                            STATUS_TONE[b.status],
                          )}
                        >
                          {t(`batchStatus.${b.status}`)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </section>
      ) : null}
    </div>
  );
}

function EntryCard({
  href,
  Icon,
  title,
  lead,
  muted,
}: {
  href: string;
  Icon: React.ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
  title: string;
  lead: string;
  muted?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'group flex items-start gap-3 rounded-md border border-border bg-surface p-4 shadow-card transition-colors',
        'hover:border-border-strong hover:bg-surface-sunken',
      )}
    >
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-sm',
          muted ? 'bg-surface-sunken text-muted' : 'bg-primary-soft text-primary-soft-fg',
        )}
      >
        <Icon aria-hidden size={20} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center justify-between gap-2 font-medium">
          {title}
          <ChevronRight aria-hidden size={16} className="text-muted transition-transform group-hover:translate-x-0.5" />
        </span>
        <span className="text-sm text-muted">{lead}</span>
      </span>
    </Link>
  );
}
