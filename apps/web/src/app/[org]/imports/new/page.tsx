import { IMPORT_ENTITIES, type ImportEntity } from '@retail/shared/import';
import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ImportWizard } from '@/features/imports';
import { lastMapping } from '@/features/imports/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('imports');
  return { title: t('newTitle') };
}

/** Файлаас оруулах: ?entity=products|stock|sales. Өмнөх тааруулгыг санаж, дахин санал болгоно. */
export default async function NewImportPage({ params, searchParams }: PageProps<'/[org]/imports/new'>) {
  const { org: slug } = await params;
  const sp = (await searchParams) as Record<string, string | string[] | undefined>;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const base = `/${slug}/imports`;
  if (!ctx.permissions.includes('imports.manage')) redirect(base);
  const raw = Array.isArray(sp.entity) ? sp.entity[0] : sp.entity;
  if (!raw || !(IMPORT_ENTITIES as readonly string[]).includes(raw)) redirect(base);
  const entity = raw as ImportEntity;

  const [t, previous] = await Promise.all([getTranslations('imports'), lastMapping(ctx.organization.id, entity)]);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={base} className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={16} />
          {t('title')}
        </Link>
        <h1 className="text-xl font-semibold">{t(`newEntity.${entity}`)}</h1>
        <p className="text-base text-muted">{t(`entityLead.${entity}`)}</p>
      </div>
      <ImportWizard orgId={ctx.organization.id} base={base} entity={entity} previousMapping={previous} />
    </div>
  );
}
