import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { getSessionContext } from '@/features/organizations/server';
import { StaffCreateForm, StaffRowActions } from '@/features/staff';
import { listStaff } from '@/features/staff/server';
import { env } from '@/lib/env';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('staff');
  return { title: t('title') };
}

/** Ажилтнууд (худалдагч, салбарын менежер): PIN-ээр нэвтэрнэ. Зөвхөн members.manage эрхтэй. */
export default async function StaffPage({ params }: PageProps<'/[org]/staff'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('members.manage')) notFound();

  const [t, staff] = await Promise.all([getTranslations(), listStaff(ctx.organization.id)]);
  const branchName = new Map(ctx.branches.map((b) => [b.id, b.name]));
  const loginUrl = `${env.NEXT_PUBLIC_SITE_URL}/login/pin?org=${ctx.organization.slug}`;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t('staff.title')}</h1>
        <p className="text-base text-muted">{t('staff.lead')}</p>
      </div>

      <Card className="flex flex-col gap-2 p-4">
        <p className="text-sm font-medium">{t('staff.loginLink')}</p>
        <code className="num break-all rounded-sm bg-surface-sunken px-2 py-1.5 text-sm">{loginUrl}</code>
        <p className="text-sm text-muted">{t('staff.loginLinkHint')}</p>
      </Card>

      <Card className="flex flex-col gap-4 p-6">
        <h2 className="text-lg font-semibold">{t('staff.addTitle')}</h2>
        <StaffCreateForm
          orgId={ctx.organization.id}
          slug={ctx.organization.slug}
          branches={ctx.branches.map((b) => ({ id: b.id, name: b.name }))}
        />
      </Card>

      <Card className="overflow-x-auto">
        {staff.length === 0 ? (
          <p className="p-6 text-base text-muted">{t('staff.empty')}</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">{t('staff.displayName')}</th>
                <th className="px-4 py-3 font-medium">{t('staff.username')}</th>
                <th className="px-4 py-3 font-medium">{t('staff.role')}</th>
                <th className="px-4 py-3 font-medium">{t('staff.branch')}</th>
                <th className="px-4 py-3 font-medium">{t('staff.status')}</th>
                <th className="px-4 py-3">
                  <span className="sr-only">{t('staff.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {staff.map((m) => (
                <tr key={m.id} className={m.status === 'disabled' ? 'text-muted' : undefined}>
                  <td className="px-4 py-3 font-medium">{m.display_name}</td>
                  <td className="px-4 py-3">{m.username}</td>
                  <td className="px-4 py-3">
                    {m.role_code === 'cashier' || m.role_code === 'branch_manager'
                      ? t(`staff.roles.${m.role_code}`)
                      : '—'}
                  </td>
                  <td className="px-4 py-3">
                    {m.branch_id ? (branchName.get(m.branch_id) ?? '—') : t('staff.allBranches')}
                  </td>
                  <td className="px-4 py-3">{t(m.status === 'disabled' ? 'staff.disabled' : 'staff.active')}</td>
                  <td className="px-4 py-3">
                    <StaffRowActions id={m.id} slug={ctx.organization.slug} active={m.status !== 'disabled'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
