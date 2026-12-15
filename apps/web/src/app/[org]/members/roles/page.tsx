import { Plus, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { listRoles } from '@/features/access/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('access');
  return { title: t('tabs.roles') };
}

/** Үүргүүд: 4 үндсэн (загвараас хуулсан) + байгууллагын өөрийн. Үүрэг бүр хэдэн зөвшөөрөлтэй, хэдэн хүнд олгогдсон. */
export default async function RolesPage({ params }: PageProps<'/[org]/members/roles'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('roles.manage')) notFound();
  const [t, roles] = await Promise.all([getTranslations(), listRoles(ctx.organization.id)]);
  const live = roles.filter((r) => !r.archived_at);
  const base = `/${slug}/members/roles`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted">{t('access.rolesLead')}</p>
        <Link href={`${base}/new`} className={buttonClass('secondary', 'sm')}>
          <Plus aria-hidden size={16} />
          {t('access.newRole')}
        </Link>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {live.map((r) => (
          <li key={r.id}>
            <Link href={`${base}/${r.id}`} className="block h-full">
              <Card className="flex h-full flex-col gap-2 p-5 transition-colors hover:border-border-strong">
                <div className="flex items-center gap-2">
                  <ShieldCheck aria-hidden size={16} className="text-muted" />
                  <span className="font-semibold">{r.name}</span>
                  {r.is_system ? (
                    <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-sm text-muted">
                      {r.changed ? t('access.systemChanged') : t('access.system')}
                    </span>
                  ) : null}
                </div>
                <p className="text-sm text-muted">
                  {t('access.roleStats', { permissions: r.permissions.length, holders: r.holders })}
                </p>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
