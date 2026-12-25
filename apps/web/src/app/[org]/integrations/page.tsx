import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { ApiKeysPanel } from '@/features/integrations';
import { listApiKeys } from '@/features/integrations/server';
import { getSessionContext } from '@/features/organizations/server';
import { env } from '@/lib/env';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('integrations');
  return { title: t('title') };
}

/** 1А: гадны POS-ын API түлхүүр. Зөвхөн integrations.manage эрхтэй. */
export default async function IntegrationsPage({ params }: PageProps<'/[org]/integrations'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('integrations.manage')) notFound();
  const [t, keys] = await Promise.all([getTranslations('integrations'), listApiKeys(ctx.organization.id)]);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <p className="text-base text-muted">{t('lead')}</p>
      </div>
      <Card className="p-4">
        <p className="text-sm text-muted">{t('docs', { url: `${env.NEXT_PUBLIC_SITE_URL}/api/v1/sales` })}</p>
      </Card>
      <ApiKeysPanel orgId={ctx.organization.id} branches={ctx.branches} keys={keys} />
    </div>
  );
}
