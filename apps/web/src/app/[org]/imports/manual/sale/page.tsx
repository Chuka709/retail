import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ManualSaleForm } from '@/features/imports';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('imports');
  return { title: t('manualSale') };
}

/**
 * Гараар оруулах. Эрхийг (sales.create) RPC салбар бүрээр шалгана; энд зөвхөн эрх огт алга бол тайлбар харуулна.
 * Админ үүрэгт энэ эрх анхнаасаа байхгүй (үүргийн хуваарилалт) — «Эрх» хуудаснаас нэмж болно.
 */
export default async function ManualSalePage({ params }: PageProps<'/[org]/imports/manual/sale'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const t = await getTranslations('imports');
  const allowed = ctx.permissions.includes('sales.create') || ctx.branch_permissions.includes('sales.create');
  const canGrant = ctx.permissions.includes('roles.manage');
  const base = `/${slug}/imports`;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={base} className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={16} />
          {t('title')}
        </Link>
        <h1 className="text-xl font-semibold">{t('manualSale')}</h1>
        <p className="text-base text-muted">{t('manualSaleLead')}</p>
      </div>
      {allowed ? (
        <ManualSaleForm orgId={ctx.organization.id} branches={ctx.branches} />
      ) : (
        <div role="status" className="flex flex-col gap-2 rounded-md bg-warning-bg px-4 py-3">
          <p className="text-sm font-medium">{t('needRole.sale')}</p>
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
