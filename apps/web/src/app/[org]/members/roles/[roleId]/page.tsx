import { ChevronLeft, CircleCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { Card } from '@/components/ui/card';
import { ActionButton, archiveRoleAction, RoleEditor } from '@/features/access';
import { listPermissions, listRoles } from '@/features/access/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('access');
  return { title: t('tabs.roles') };
}

export default async function RolePage({ params, searchParams }: PageProps<'/[org]/members/roles/[roleId]'>) {
  const { org: slug, roleId } = await params;
  const { created } = (await searchParams) as { created?: string };
  if (!z.uuid().safeParse(roleId).success) notFound();
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('roles.manage')) notFound();
  const [t, roles, permissions] = await Promise.all([
    getTranslations(),
    listRoles(ctx.organization.id),
    listPermissions(),
  ]);
  const role = roles.find((r) => r.id === roleId);
  if (!role) notFound();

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
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{role.name}</h2>
          <p className="text-sm text-muted">
            {role.is_system ? t('access.systemLead') : t('access.customLead')}{' '}
            {t('access.roleStats', { permissions: role.permissions.length, holders: role.holders })}
          </p>
          {created ? (
            <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
              <CircleCheck aria-hidden size={14} />
              {t('access.roleCreated')}
            </p>
          ) : null}
        </div>
        <RoleEditor
          orgId={ctx.organization.id}
          slug={slug}
          role={role}
          permissions={permissions}
          canEdit={!role.archived_at}
        />
      </Card>
      {role.is_system || role.archived_at ? null : (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="flex max-w-md flex-col gap-1">
            <h3 className="text-base font-semibold">{t('access.archiveRole')}</h3>
            <p className="text-sm text-muted">{t('access.archiveRoleLead')}</p>
          </div>
          <ActionButton
            action={archiveRoleAction}
            fields={{ roleId: role.id, slug }}
            label={t('access.archiveRole')}
            confirm={t('access.archiveRoleConfirm', { name: role.name })}
            variant="danger"
          />
        </Card>
      )}
    </div>
  );
}
