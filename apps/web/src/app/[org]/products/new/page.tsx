import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { ProductForm } from '@/features/catalog';
import { listBrands, listCategories, listUnits } from '@/features/catalog/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('catalog');
  return { title: t('new') };
}

export default async function NewProductPage({ params }: PageProps<'/[org]/products/new'>) {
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

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/${slug}/products`} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={14} />
          {t('catalog.title')}
        </Link>
        <h1 className="text-xl font-semibold">{t('catalog.new')}</h1>
      </div>
      <Card className="p-6">
        <ProductForm
          orgId={orgId}
          slug={slug}
          categories={categories}
          brands={brands}
          units={units}
          canPrice={ctx.permissions.includes('price.update')}
        />
      </Card>
    </div>
  );
}
