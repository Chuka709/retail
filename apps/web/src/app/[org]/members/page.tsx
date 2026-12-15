import { ChevronRight, KeyRound, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { isActive, listMembers, listRoles } from '@/features/access/server';
import { listBranches, listRegions } from '@/features/branches/server';
import { getSessionContext } from '@/features/organizations/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('access');
  return { title: t('title') };
}

/** Хүмүүс ба тэдний хүчинтэй эрх (үүрэг · хүрээ · дуусах өдөр). Мөрийг дарахад дэлгэрэнгүй. */
export default async function MembersPage({ params }: PageProps<'/[org]/members'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const canMembers = ctx.permissions.includes('members.manage') || ctx.branch_permissions.includes('members.manage');
  if (!canMembers) redirect(`/${slug}/members/roles`);
  const orgId = ctx.organization.id;

  const [t, format, members, roles, branches, regions] = await Promise.all([
    getTranslations(),
    getFormatter(),
    listMembers(orgId),
    listRoles(orgId),
    listBranches(orgId),
    listRegions(orgId),
  ]);
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  const branchCode = new Map(branches.map((b) => [b.id, b.code]));
  const regionName = new Map(regions.map((r) => [r.id, r.name]));
  const now = Date.now();

  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">{t('access.person')}</th>
            <th className="px-4 py-3 font-medium">{t('access.signIn')}</th>
            <th className="px-4 py-3 font-medium">{t('access.rolesColumn')}</th>
            <th className="w-10 px-4 py-3">
              <span className="sr-only">{t('access.open')}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {members.map((m) => {
            const active = m.assignments.filter((a) => isActive(a, now));
            return (
              <tr key={m.id} className={cn('group hover:bg-surface-sunken', m.status === 'disabled' && 'text-muted')}>
                <td className="px-4 py-3">
                  <Link
                    href={`/${slug}/members/${m.id}`}
                    className="font-medium underline-offset-4 group-hover:underline"
                  >
                    {m.name}
                  </Link>
                  {m.id === ctx.membership?.id ? <span className="ml-2 text-muted">{t('access.you')}</span> : null}
                  {m.status !== 'active' ? (
                    <span className="block text-muted">{t(`access.status.${m.status}`)}</span>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-muted">
                  <span className="flex items-center gap-1.5">
                    {m.username ? <KeyRound aria-hidden size={14} /> : <UserRound aria-hidden size={14} />}
                    {m.username ? t('access.viaPin', { username: m.username }) : t('access.viaAccount')}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {active.length === 0 ? (
                    <span className="text-muted">{t('access.noRoles')}</span>
                  ) : (
                    <ul className="flex flex-wrap gap-1.5">
                      {active.map((a) => (
                        <li key={a.id} className="rounded-full bg-surface-sunken px-2.5 py-0.5">
                          {roleName.get(a.role_id) ?? '—'}
                          <span className="text-muted">
                            {' · '}
                            {a.branch_id
                              ? (branchCode.get(a.branch_id) ?? t('access.otherBranch'))
                              : a.region_id
                                ? (regionName.get(a.region_id) ?? '—')
                                : t('access.scopes.org')}
                            {a.valid_until
                              ? ` · ${t('access.untilShort', { date: format.dateTime(new Date(a.valid_until), { month: 'short', day: 'numeric' }) })}`
                              : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="px-4 py-3 text-muted">
                  <ChevronRight aria-hidden size={16} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
