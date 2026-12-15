import { Plus, Settings2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { buttonClass } from '@/components/ui/button';
import { flattenTree, ProductBrowser, parseListParams } from '@/features/catalog';
import { listBrands, listCategories, searchProducts } from '@/features/catalog/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('catalog');
  return { title: t('title') };
}

/**
 * Бараа: хайлт (кирилл/латин галиг, SKU, бар код), ангилал/брэндээр шүүх, 50-аар хуудаслана.
 * Эхний үр дүнг сервер зурна; цааш бичих явцад ProductBrowser хөтчөөс Supabase руу шууд хайна.
 * URL-аар хуваалцаж болно, JS-гүй ч ажиллана. Тоолох асуулга хийхгүй.
 */
export default async function ProductsPage({ params: routeParams, searchParams }: PageProps<'/[org]/products'>) {
  const { org: slug } = await routeParams;
  const sp = (await searchParams) as Record<string, string | string[] | undefined>;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const orgId = ctx.organization.id;
  const canManage = ctx.permissions.includes('catalog.manage');

  const params = parseListParams((k) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  });

  const [t, categories, brands, result] = await Promise.all([
    getTranslations(),
    listCategories(orgId),
    listBrands(orgId),
    searchProducts(orgId, params),
  ]);
  const tree = flattenTree(categories);
  const base = `/${slug}/products`;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">{t('catalog.title')}</h1>
          <p className="text-base text-muted">{t('catalog.lead')}</p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Link href={`${base}/setup`} className={buttonClass('secondary')}>
              <Settings2 aria-hidden size={16} />
              {t('catalog.setup.title')}
            </Link>
            <Link href={`${base}/new`} className={buttonClass('primary')}>
              <Plus aria-hidden size={16} />
              {t('catalog.new')}
            </Link>
          </div>
        ) : null}
      </div>

      <ProductBrowser
        orgId={orgId}
        base={base}
        initial={params}
        initialData={result}
        categories={tree
          .filter((c) => !c.archived_at)
          .map((c) => ({ id: c.id, label: `${'\u2003'.repeat(c.depth)}${c.name}` }))}
        brands={brands.filter((b) => !b.archived_at).map((b) => ({ id: b.id, label: b.name }))}
        catPath={Object.fromEntries(tree.map((c) => [c.id, c.path]))}
        brandName={Object.fromEntries(brands.map((b) => [b.id, b.name]))}
        canManage={canManage}
      />
    </div>
  );
}
