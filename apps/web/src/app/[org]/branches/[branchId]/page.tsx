import { nextCode } from '@retail/shared/schemas/branch';
import { ChevronLeft, CircleCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BranchForm, DeviceSection, setBranchArchivedAction } from '@/features/branches';
import { getBranch, listDevices, listRegions, myPermissionsAt } from '@/features/branches/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('branches');
  return { title: t('title') };
}

/** Салбарын хуудас: мэдээлэл (branches.manage), касс (devices.manage). Хүрээнээс гадуур бол 404 (RLS). */
export default async function BranchPage({ params, searchParams }: PageProps<'/[org]/branches/[branchId]'>) {
  const { org: slug, branchId } = await params;
  const { created } = (await searchParams) as { created?: string };
  if (!z.uuid().safeParse(branchId).success) notFound();
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const orgId = ctx.organization.id;
  const branch = await getBranch(orgId, branchId);
  if (!branch) notFound();

  const canEdit = ctx.permissions.includes('branches.manage');
  const [t, devices, regions, here] = await Promise.all([
    getTranslations(),
    listDevices(branchId),
    canEdit ? listRegions(orgId) : Promise.resolve([]),
    ctx.membership ? myPermissionsAt(ctx.membership.id, branch) : Promise.resolve([]),
  ]);
  const canDevices = here.includes('devices.manage');
  const archived = !!branch.archived_at;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/${slug}/branches`} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={14} />
          {t('branches.title')}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <span className="num rounded-sm bg-surface-sunken px-2 py-0.5 text-sm font-medium">{branch.code}</span>
          <h1 className="text-xl font-semibold">{branch.name}</h1>
          {archived ? (
            <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-sm text-muted">
              {t('branches.statuses.archived')}
            </span>
          ) : null}
        </div>
        {created ? (
          <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
            <CircleCheck aria-hidden size={14} />
            {t('branches.createdNext')}
          </p>
        ) : null}
      </div>

      <Card className="flex flex-col gap-4 p-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{t('devices.title')}</h2>
          <p className="text-sm text-muted">{t('devices.lead')}</p>
        </div>
        <DeviceSection
          orgId={orgId}
          slug={slug}
          branchId={branch.id}
          branchCode={branch.code}
          devices={devices}
          canManage={canDevices && !archived}
          suggestedCode={nextCode(
            'K',
            devices.map((d) => d.code),
            1,
          )}
        />
      </Card>

      {canEdit ? (
        <Card className="p-6">
          <h2 className="mb-5 text-lg font-semibold">{t('branches.details')}</h2>
          <BranchForm orgId={orgId} slug={slug} branch={branch} regions={regions} />
        </Card>
      ) : (
        <Card className="grid gap-3 p-6 text-sm sm:grid-cols-2">
          <p>
            <span className="block text-muted">{t('branches.address')}</span>
            {[branch.province, branch.district, branch.khoroo, branch.address_line].filter(Boolean).join(', ') || '—'}
          </p>
          <p>
            <span className="block text-muted">{t('branches.phone')}</span>
            <span className="num">{branch.phone ?? '—'}</span>
          </p>
        </Card>
      )}

      {canEdit ? (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="flex max-w-md flex-col gap-1">
            <h2 className="text-base font-semibold">
              {archived ? t('branches.restoreTitle') : t('branches.archiveTitle')}
            </h2>
            <p className="text-sm text-muted">{archived ? t('branches.restoreLead') : t('branches.archiveLead')}</p>
          </div>
          <form action={setBranchArchivedAction}>
            <input type="hidden" name="branchId" value={branch.id} />
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="archive" value={archived ? 'false' : 'true'} />
            <button type="submit" className={buttonClass(archived ? 'secondary' : 'danger', 'sm')}>
              {archived ? t('branches.restore') : t('branches.archive')}
            </button>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
