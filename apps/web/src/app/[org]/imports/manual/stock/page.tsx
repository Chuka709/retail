import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ManualStockForm } from '@/features/imports';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('imports');
  return { title: t('manualStock') };
}

/**
 * Гараар оруулах. Эрхийг (stock.adjust) RPC салбар бүрээр шалгана; энд зөвхөн эрх огт алга бол тайлбар харуулна.
 * Админ үүрэгт энэ эрх анхнаасаа байхгүй (үүргийн хуваарилалт) — «Эрх» хуудаснаас нэмж болно.
 */
export default async function ManualStockPage({ params }: PageProps<'/[org]/imports/manual/stock'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const t = await getTranslations('imports');
  const allowed = ctx.permissions.includes('stock.adjust') || ctx.branch_permissions.includes('stock.adjust');
  const canGrant = ctx.permissions.includes('roles.manage');
  const base = `/${slug}/imports`;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={base} className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={16} />
          {t('title')}
        </Link>
        <h1 className="text-xl font-semibold">{t('manualStock')}</h1>
        <p className="text-base text-muted">{t('manualStockLead')}</p>
      </div>
      {allowed ? (
        <ManualStockForm orgId={ctx.organization.id} branches={ctx.branches} />
      ) : (
        <div role="status" className="flex flex-col gap-2 rounded-md bg-warning-bg px-4 py-3">
          <p className="text-sm font-medium">{t('needRole.stock')}</p>
          <p className="text-sm text-muted">{canGrant ? t('needRole.howAdmin') : t('needRole.howOther')}</p>
          {canGrant ? (
            <Link
              href={`/${slug}/members/roles`}
              className="w-fit text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {t('needRole.open')}
            </Link>
          ) : null}
        </div>
      )}
    </div>
  );
}
