import { ChevronLeft, Clock } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { Card } from '@/components/ui/card';
import { ActionButton, ADMIN_PERMISSIONS, AssignForm, endAssignmentAction } from '@/features/access';
import { getMember, isActive, listRoles } from '@/features/access/server';
import { listBranches, listRegions } from '@/features/branches/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('access');
  return { title: t('title') };
}

/** Нэг хүний эрхүүд: хүчинтэй олголтууд (цуцлах) + шинэ эрх олгох. Өөрийн эрхийг өөрчлөхгүй. */
export default async function MemberPage({ params }: PageProps<'/[org]/members/[memberId]'>) {
  const { org: slug, memberId } = await params;
  if (!z.uuid().safeParse(memberId).success) notFound();
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const orgLevel = ctx.permissions.includes('members.manage');
  if (!orgLevel && !ctx.branch_permissions.includes('members.manage')) notFound();
  const orgId = ctx.organization.id;
  const member = await getMember(orgId, memberId);
  if (!member) notFound();

  const [t, format, roles, branches, regions] = await Promise.all([
    getTranslations(),
    getFormatter(),
    listRoles(orgId),
    listBranches(orgId),
    listRegions(orgId),
  ]);
  const self = member.id === ctx.membership?.id;
  const now = Date.now();
  const active = member.assignments.filter((a) => isActive(a, now));
  const upcoming = member.assignments.filter((a) => Date.parse(a.valid_from) > now);
  const roleById = new Map(roles.map((r) => [r.id, r]));
  const branchById = new Map(branches.map((b) => [b.id, b]));
  const regionName = new Map(regions.map((r) => [r.id, r.name]));
  const own = new Set(ctx.permissions);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(new Date());

  const scopeText = (a: { region_id: string | null; branch_id: string | null }) => {
    if (a.branch_id) {
      const b = branchById.get(a.branch_id);
      return b ? `${t('access.scopes.branch')}: ${b.code} · ${b.name}` : t('access.otherBranch');
    }
    if (a.region_id) return `${t('access.scopes.region')}: ${regionName.get(a.region_id) ?? '—'}`;
    return t('access.wholeOrg');
  };

  // Олгох боломжтой үүргүүд: архивлагдаагүй. PIN данс админ эрхтэй үүрэг авахгүй. roles.manage-гүй HR өөрт
  // байхгүй зөвшөөрөлтэй үүргийг олгохгүй (DB шалгана, энд урьдчилж идэвхгүй болгоно).
  const assignable = roles
    .filter((r) => !r.archived_at)
    .map((r) => ({
      id: r.id,
      name: r.name,
      locked:
        (!!member.username && r.permissions.some((p) => ADMIN_PERMISSIONS.includes(p))) ||
        (orgLevel && !own.has('roles.manage') && r.permissions.some((p) => !own.has(p))),
    }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/${slug}/members`} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={14} />
          {t('access.tabs.people')}
        </Link>
        <h2 className="text-lg font-semibold">
          {member.name}
          {self ? <span className="ml-2 text-base font-normal text-muted">{t('access.you')}</span> : null}
        </h2>
        <p className="text-sm text-muted">
          {member.username ? t('access.viaPin', { username: member.username }) : t('access.viaAccount')}
          {member.status !== 'active' ? ` · ${t(`access.status.${member.status}`)}` : ''}
        </p>
      </div>

      <Card className="flex flex-col gap-4 p-6">
        <h3 className="text-base font-semibold">{t('access.currentRoles')}</h3>
        {active.length + upcoming.length === 0 ? (
          <p className="text-sm text-muted">{t('access.noRolesLong')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-sm border border-border">
            {[...active, ...upcoming].map((a) => {
              const role = roleById.get(a.role_id);
              return (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium">{role?.name ?? '—'}</span>
                    <span className="text-sm text-muted">{scopeText(a)}</span>
                    {a.valid_until ? (
                      <span className="flex items-center gap-1 text-sm text-warning">
                        <Clock aria-hidden size={13} />
                        {t('access.temporaryUntil', {
                          date: format.dateTime(new Date(a.valid_until), {
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric',
                          }),
                        })}
                      </span>
                    ) : null}
                  </div>
                  {self ? null : (
                    <ActionButton
                      action={endAssignmentAction}
                      fields={{ assignmentId: a.id, slug }}
                      label={t('access.revoke')}
                      confirm={t('access.revokeConfirm', { role: role?.name ?? '', name: member.name })}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="flex flex-col gap-4 p-6">
        <div className="flex flex-col gap-1">
          <h3 className="text-base font-semibold">{t('access.grantTitle')}</h3>
          <p className="text-sm text-muted">{self ? t('access.selfLocked') : t('access.grantLead')}</p>
        </div>
        {self || member.status === 'disabled' ? null : (
          <AssignForm
            orgId={orgId}
            slug={slug}
            membershipId={member.id}
            roles={assignable}
            regions={regions.filter((r) => !r.archived_at).map((r) => ({ id: r.id, name: r.name }))}
            branches={branches.filter((b) => !b.archived_at).map((b) => ({ id: b.id, name: b.name, code: b.code }))}
            scopes={orgLevel ? ['org', 'region', 'branch'] : ['branch']}
            today={today}
          />
        )}
      </Card>
    </div>
  );
}
