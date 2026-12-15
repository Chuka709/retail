import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { TabLink } from '@/components/patterns/tab-link';
import { getSessionContext } from '@/features/organizations/server';

/** «Эрх» хэсэг: Хүмүүс | Үүрэг табууд. Хүн удирдах эрхгүй бол 404. */
export default async function MembersLayout({ children, params }: LayoutProps<'/[org]/members'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  const canMembers =
    !!ctx && (ctx.permissions.includes('members.manage') || ctx.branch_permissions.includes('members.manage'));
  const canRoles = !!ctx?.permissions.includes('roles.manage');
  if (!canMembers && !canRoles) notFound();
  const t = await getTranslations('access');
  const base = `/${slug}/members`;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <p className="text-base text-muted">{t('lead')}</p>
      </div>
      {canMembers && canRoles ? (
        <nav aria-label={t('title')} className="flex gap-1 border-b border-border">
          <TabLink href={base} except={`${base}/roles`}>
            {t('tabs.people')}
          </TabLink>
          <TabLink href={`${base}/roles`}>{t('tabs.roles')}</TabLink>
        </nav>
      ) : null}
      {children}
    </div>
  );
}
