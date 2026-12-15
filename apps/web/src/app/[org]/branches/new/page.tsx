import { nextCode } from '@retail/shared/schemas/branch';
import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { BranchForm } from '@/features/branches';
import { listBranches, listRegions } from '@/features/branches/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('branches');
  return { title: t('new') };
}

export default async function NewBranchPage({ params }: PageProps<'/[org]/branches/new'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('branches.manage')) notFound();
  const orgId = ctx.organization.id;
  const [t, branches, regions] = await Promise.all([getTranslations(), listBranches(orgId), listRegions(orgId)]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/${slug}/branches`} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={14} />
          {t('branches.title')}
        </Link>
        <h1 className="text-xl font-semibold">{t('branches.new')}</h1>
      </div>
      <Card className="p-6">
        <BranchForm
          orgId={orgId}
          slug={slug}
          regions={regions}
          suggestedCode={nextCode(
            'S',
            branches.map((b) => b.code),
            2,
          )}
        />
      </Card>
    </div>
  );
}
