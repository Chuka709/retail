import { formatMoney, fromDecimalString } from '@retail/shared/money';
import { ChevronLeft, CircleCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BranchPrices, ProductForm, setProductArchivedAction } from '@/features/catalog';
import { getPriceHistory, getProduct, listBrands, listCategories, listUnits } from '@/features/catalog/server';
import { getSessionContext } from '@/features/organizations/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('catalog');
  return { title: t('title') };
}

/**
 * Барааны хуудас: мэдээлэл (catalog.manage засна, бусад нь зөвхөн харна), салбарын үнэ (price.update),
 * үнийн түүх. Өртөг энд огт байхгүй — борлуулагчид харагдахгүй.
 */
export default async function ProductPage({ params, searchParams }: PageProps<'/[org]/products/[productId]'>) {
  const { org: slug, productId } = await params;
  const { created } = (await searchParams) as { created?: string };
  if (!z.uuid().safeParse(productId).success) notFound();
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const orgId = ctx.organization.id;
  const product = await getProduct(orgId, productId);
  if (!product || product.kind === 'bundle') notFound();

  const canEdit = ctx.permissions.includes('catalog.manage');
  const canPrice = ctx.permissions.includes('price.update');
  const canBranchPrice = canPrice || ctx.branch_permissions.includes('price.update');
  const [t, format, categories, brands, units, history] = await Promise.all([
    getTranslations(),
    getFormatter(),
    listCategories(orgId),
    listBrands(orgId),
    listUnits(orgId),
    getPriceHistory(
      orgId,
      product.variants.map((v) => v.id),
    ),
  ]);
  const archived = !!product.archived_at;
  const variantLabel = new Map(product.variants.map((v) => [v.id, v.name || v.sku]));
  const branchName = new Map(ctx.branches.map((b) => [b.id, b.name]));

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`/${slug}/products`} className="flex w-fit items-center gap-1 text-sm text-muted hover:text-text">
          <ChevronLeft aria-hidden size={14} />
          {t('catalog.title')}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">{product.name}</h1>
          {archived ? (
            <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-sm text-muted">
              {t('catalog.archived')}
            </span>
          ) : null}
          {canEdit ? (
            <form action={setProductArchivedAction} className="ml-auto">
              <input type="hidden" name="productId" value={product.id} />
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="archive" value={archived ? 'false' : 'true'} />
              <button type="submit" className={buttonClass('ghost', 'sm')}>
                {archived ? t('catalog.restore') : t('catalog.archive')}
              </button>
            </form>
          ) : null}
        </div>
        {created ? (
          <p className="flex items-center gap-1.5 text-sm text-success" aria-live="polite">
            <CircleCheck aria-hidden size={14} />
            {t('catalog.created')}
          </p>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card className="h-fit p-6">
          <ProductForm
            key={product.variants.map((v) => v.id).join()}
            orgId={orgId}
            slug={slug}
            product={product}
            categories={categories}
            brands={brands}
            units={units}
            canPrice={canPrice}
            readOnly={!canEdit || archived}
          />
        </Card>

        <div className="flex flex-col gap-6">
          {canBranchPrice && !archived && ctx.branches.length > 0 ? (
            <Card className="flex flex-col gap-3 p-5">
              <div className="flex flex-col gap-1">
                <h2 className="text-base font-semibold">{t('catalog.branchPrices')}</h2>
                <p className="text-sm text-muted">{t('catalog.branchPricesLead')}</p>
              </div>
              <BranchPrices
                orgId={orgId}
                slug={slug}
                productId={product.id}
                variants={product.variants}
                branches={ctx.branches}
              />
            </Card>
          ) : null}

          <Card className="flex flex-col gap-3 p-5">
            <h2 className="text-base font-semibold">{t('catalog.history')}</h2>
            {history.length === 0 ? (
              <p className="text-sm text-muted">{t('catalog.noHistory')}</p>
            ) : (
              <ol className="flex flex-col divide-y divide-border">
                {history.map((h) => (
                  <li key={h.id} className="flex items-baseline gap-3 py-2 text-sm">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">
                        {h.branch_id
                          ? (branchName.get(h.branch_id) ?? t('catalog.otherBranch'))
                          : t('catalog.basePrice')}
                        {product.variants.length > 1 ? (
                          <span className="text-muted"> · {variantLabel.get(h.variant_id) ?? '—'}</span>
                        ) : null}
                      </span>
                      <span className="num text-muted">
                        {format.dateTime(new Date(h.created_at), {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                          timeZone: 'Asia/Ulaanbaatar',
                        })}
                      </span>
                    </span>
                    <span className="num font-medium">{formatMoney(fromDecimalString(h.price))}</span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
