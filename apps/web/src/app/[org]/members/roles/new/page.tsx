import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { RoleEditor } from '@/features/access';
import { listPermissions } from '@/features/access/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('access');
  return { title: t('newRole') };
}

export default async function NewRolePage({ params }: PageProps<'/[org]/members/roles/new'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('roles.manage')) notFound();
  const [t, permissions] = await Promise.all([getTranslations(), listPermissions()]);

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={`/${slug}/members/roles`}
        className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text"
      >
        <ChevronLeft aria-hidden size={14} />
        {t('access.tabs.roles')}
      </Link>
      <Card className="flex flex-col gap-5 p-6">
        <h2 className="text-lg font-semibold">{t('access.newRole')}</h2>
        <RoleEditor orgId={ctx.organization.id} slug={slug} permissions={permissions} canEdit />
      </Card>
    </div>
  );
}
