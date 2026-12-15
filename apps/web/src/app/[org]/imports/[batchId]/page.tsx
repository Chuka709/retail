import { formatNumber } from '@retail/shared/number';
import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { BatchView, formatDateTime } from '@/features/imports';
import { getBatch, getFixOptions } from '@/features/imports/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('imports');
  return { title: t('batchTitle') };
}

const ROLLBACK_DAYS = 7;

/** Нэг импортын багц: урьдчилан харах, батлах, буцаах. RLS нь imports.manage-гүйд мөрийг нуудаг. */
export default async function BatchPage({ params }: PageProps<'/[org]/imports/[batchId]'>) {
  const { org: slug, batchId } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('imports.manage')) notFound();
  const [t, batch] = await Promise.all([getTranslations('imports'), getBatch(ctx.organization.id, batchId)]);
  if (!batch) notFound();
  // Засах сонголтын жагсаалтыг (салбар, нэгж) зөвхөн засах зүйл байгаа үед нэг удаа татна.
  const fixOptions =
    batch.status === 'validated' && batch.error_rows + batch.skipped_rows > 0
      ? await getFixOptions(ctx.organization.id)
      : null;
  const base = `/${slug}/imports`;
  const committedMs = batch.committed_at ? new Date(batch.committed_at).getTime() : 0;
  const canRollback =
    batch.status === 'committed' && Date.now() - committedMs < ROLLBACK_DAYS * 24 * 3600 * 1000 - 60_000;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={base} className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={16} />
          {t('title')}
        </Link>
        <h1 className="text-xl font-semibold">{t(`newEntity.${batch.entity}`)}</h1>
        <p className="num text-sm text-muted">
          {batch.file_name || t('noFileName')} ·{' '}
          {t('rowsN', { count: batch.total_rows, n: formatNumber(batch.total_rows) })} ·{' '}
          {formatDateTime(batch.created_at)}
        </p>
      </div>
      <BatchView
        batch={batch}
        canRollback={canRollback}
        listHref={base}
        orgId={ctx.organization.id}
        fixOptions={fixOptions}
      />
    </div>
  );
}
