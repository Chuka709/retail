import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getSessionContext } from '@/features/organizations/server';
import { PosTerminal } from '@/features/pos';
import { listPosDevices } from '@/features/pos/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pos');
  return { title: t('title') };
}

/** 1.8 Хөнгөн POS. Эрх (sales.create, shift.manage, …) RPC салбар бүрээр шалгана. */
export default async function PosPage({ params }: PageProps<'/[org]/pos'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  if (!ctx.permissions.includes('sales.create') && !ctx.branch_permissions.includes('sales.create')) notFound();
  const [t, devices] = await Promise.all([getTranslations('pos'), listPosDevices(ctx.organization.id)]);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1 print:hidden">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <p className="text-base text-muted">{t('lead')}</p>
      </div>
      <PosTerminal
        orgId={ctx.organization.id}
        memberId={ctx.membership?.id ?? null}
        branches={ctx.branches}
        devices={devices}
      />
    </div>
  );
}
