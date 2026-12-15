import { formatNumber } from '@retail/shared/number';
import { MapPin, Plus, Store } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { RegionManager } from '@/features/branches';
import { listBranches, listRegions } from '@/features/branches/server';
import { getSessionContext } from '@/features/organizations/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('branches');
  return { title: t('title') };
}

const STATUS_TONE = {
  active: 'bg-success-bg text-success',
  temporarily_closed: 'bg-warning-bg text-warning',
  archived: 'bg-surface-sunken text-muted',
} as const;

/** Салбарууд: хэрэглэгчийн хамрах хүрээн дэх салбарууд (RLS). Салбарын менежер зөвхөн өөрийнхөө салбарыг харна. */
export default async function BranchesPage({ params, searchParams }: PageProps<'/[org]/branches'>) {
  const { org: slug } = await params;
  const { region, archived } = (await searchParams) as { region?: string; archived?: string };
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const orgId = ctx.organization.id;
  const canManage = ctx.permissions.includes('branches.manage');

  const [t, branches, regions] = await Promise.all([getTranslations(), listBranches(orgId), listRegions(orgId)]);
  const regionName = new Map(regions.map((r) => [r.id, r.name]));
  const counts: Record<string, number> = {};
  for (const b of branches) if (b.region_id && !b.archived_at) counts[b.region_id] = (counts[b.region_id] ?? 0) + 1;

  const showArchived = archived === '1';
  const visible = branches.filter(
    (b) => (showArchived ? !!b.archived_at : !b.archived_at) && (!region || b.region_id === region),
  );
  const archivedCount = branches.filter((b) => b.archived_at).length;
  const activeRegions = regions.filter((r) => !r.archived_at);
  const base = `/${slug}/branches`;
  const qs = (next: { region?: string | undefined; archived?: boolean }) => {
    const p = new URLSearchParams();
    if (next.region) p.set('region', next.region);
    if (next.archived) p.set('archived', '1');
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const chip = (active: boolean) =>
    cn(
      'inline-flex h-8 items-center rounded-full border px-3 text-sm transition-colors',
      active
        ? 'border-primary bg-primary-soft text-primary-soft-fg'
        : 'border-border text-muted hover:bg-surface-sunken hover:text-text',
    );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">{t('branches.title')}</h1>
          <p className="text-base text-muted">
            {canManage ? t('branches.lead') : t('branches.leadScoped', { count: ctx.branches.length })}
          </p>
        </div>
        {canManage ? (
          <Link href={`${base}/new`} className={buttonClass('primary')}>
            <Plus aria-hidden size={16} />
            {t('branches.new')}
          </Link>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="flex min-w-0 flex-col gap-3">
          {activeRegions.length > 0 || archivedCount > 0 ? (
            <nav aria-label={t('branches.filter')} className="flex flex-wrap gap-2">
              <Link
                href={qs({ archived: showArchived })}
                className={chip(!region)}
                aria-current={!region ? 'page' : undefined}
              >
                {t('branches.allRegions')}
              </Link>
              {activeRegions.map((r) => (
                <Link
                  key={r.id}
                  href={qs({ region: r.id, archived: showArchived })}
                  className={chip(region === r.id)}
                  aria-current={region === r.id ? 'page' : undefined}
                >
                  {r.name}
                </Link>
              ))}
              {archivedCount > 0 ? (
                <Link href={qs({ region, archived: !showArchived })} className={cn(chip(showArchived), 'ml-auto')}>
                  {t('branches.archivedFilter', { count: archivedCount })}
                </Link>
              ) : null}
            </nav>
          ) : null}

          <Card className="overflow-x-auto">
            {visible.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                <span className="flex size-12 items-center justify-center rounded-full bg-surface-sunken text-muted">
                  <Store aria-hidden size={22} />
                </span>
                <p className="text-base font-medium">
                  {branches.length === 0 ? t('branches.emptyTitle') : t('branches.emptyFiltered')}
                </p>
                {branches.length === 0 ? (
                  <p className="max-w-sm text-sm text-muted">
                    {canManage ? t('branches.emptyLead') : t('branches.emptyScoped')}
                  </p>
                ) : null}
                {branches.length === 0 && canManage ? (
                  <Link href={`${base}/new`} className={buttonClass('secondary', 'sm')}>
                    {t('branches.new')}
                  </Link>
                ) : null}
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-muted">
                  <tr>
                    <th className="w-20 px-4 py-3 font-medium">{t('branches.code')}</th>
                    <th className="px-4 py-3 font-medium">{t('branches.name')}</th>
                    <th className="px-4 py-3 font-medium">{t('branches.address')}</th>
                    <th className="px-4 py-3 text-right font-medium">{t('branches.devices')}</th>
                    <th className="px-4 py-3 font-medium">{t('branches.status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visible.map((b) => {
                    const status = b.archived_at ? 'archived' : b.status;
                    const place = [b.district, b.khoroo, b.address_line].filter(Boolean).join(', ');
                    return (
                      <tr key={b.id} className="group hover:bg-surface-sunken">
                        <td className="num px-4 py-3 font-medium">{b.code}</td>
                        <td className="px-4 py-3">
                          <Link
                            href={`${base}/${b.id}`}
                            className="font-medium text-text underline-offset-4 group-hover:underline"
                          >
                            {b.name}
                          </Link>
                          <span className="block text-muted">
                            {[t(`branches.kinds.${b.kind}`), b.region_id ? regionName.get(b.region_id) : null]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <span className="flex items-center gap-1.5">
                            {b.lat !== null ? <MapPin aria-label={t('branches.hasLocation')} size={14} /> : null}
                            {place || b.province || '—'}
                          </span>
                        </td>
                        <td className="num px-4 py-3 text-right">{formatNumber(b.device_count)}</td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'inline-flex rounded-full px-2 py-0.5 text-sm font-medium',
                              STATUS_TONE[status],
                            )}
                          >
                            {t(`branches.statuses.${status}`)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        {canManage ? (
          <Card className="flex h-fit flex-col gap-3 p-5">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold">{t('regions.title')}</h2>
              <p className="text-sm text-muted">{t('regions.lead')}</p>
            </div>
            <RegionManager orgId={orgId} slug={slug} regions={regions} counts={counts} />
          </Card>
        ) : null}
      </div>
    </div>
  );
}
