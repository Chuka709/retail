import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { BrandManager, CategoryManager, UnitManager } from '@/features/catalog';
import { listBrands, listCategories, listUnits } from '@/features/catalog/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('catalog.setup');
  return { title: t('title') };
}

/** Ангилал (4 түвшин хүртэл), брэнд, хэмжих нэгж. catalog.manage эрхгүй бол 404. */
export default async function CatalogSetupPage({ params }: PageProps<'/[org]/products/setup'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('catalog.manage')) notFound();
  const orgId = ctx.organization.id;
  const [t, categories, brands, units] = await Promise.all([
    getTranslations(),
    listCategories(orgId),
    listBrands(orgId),
    listUnits(orgId),
  ]);

  const section = (title: string, lead: string, body: React.ReactNode) => (
    <Card className="flex h-fit flex-col gap-3 p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted">{lead}</p>
      </div>
      {body}
    </Card>
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/${slug}/products`} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={14} />
          {t('catalog.title')}
        </Link>
        <h1 className="text-xl font-semibold">{t('catalog.setup.title')}</h1>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        {section(
          t('catalog.setup.categories'),
          t('catalog.setup.categoriesLead'),
          <CategoryManager orgId={orgId} slug={slug} categories={categories} />,
        )}
        <div className="flex flex-col gap-6">
          {section(
            t('catalog.setup.brands'),
            t('catalog.setup.brandsLead'),
            <BrandManager orgId={orgId} slug={slug} brands={brands} />,
          )}
          {section(
            t('catalog.setup.units'),
            t('catalog.setup.unitsLead'),
            <UnitManager orgId={orgId} slug={slug} units={units} />,
          )}
        </div>
      </div>
    </div>
  );
}
