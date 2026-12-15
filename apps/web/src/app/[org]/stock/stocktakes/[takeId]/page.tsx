import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { formatDateTime } from '@/features/imports';
import { getSessionContext } from '@/features/organizations/server';
import { StocktakeView } from '@/features/stock';
import { getStocktake, getStocktakeLines } from '@/features/stock/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('stock');
  return { title: t('tabs.stocktakes') };
}

/** Нэг тооллого: тоолох (stock.count), батлах (stock.adjust), цуцлах. */
export default async function StocktakePage({ params }: PageProps<'/[org]/stock/stocktakes/[takeId]'>) {
  const { org: slug, takeId } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const orgId = ctx.organization.id;
  const take = /^[0-9a-f-]{36}$/i.test(takeId) ? await getStocktake(orgId, takeId) : null;
  if (!take) notFound();
  const [t, lines] = await Promise.all([getTranslations('stock'), getStocktakeLines(orgId, takeId, 'all')]);
  const open = take.status === 'counting';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Link
          href={`/${slug}/stock/stocktakes`}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-text"
        >
          <ChevronLeft aria-hidden size={16} />
          {t('take.back')}
        </Link>
        <h2 className="text-lg font-semibold">
          {t('take.heading', { branch: `${take.branch_code} · ${take.branch_name}` })}
        </h2>
        <p className="num text-sm text-muted">
          {[
            t(`take.statuses.${take.status}`),
            `${t('take.started')} ${formatDateTime(take.created_at)}`,
            take.posted_at ? `${t('take.posted')} ${formatDateTime(take.posted_at)}` : null,
            take.by,
            take.note,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <StocktakeView
        orgId={orgId}
        stocktakeId={take.id}
        branchId={take.branch_id}
        open={open}
        canCount={!!take.can_count}
        canPost={!!take.can_post}
        initial={lines}
      />
    </div>
  );
}
