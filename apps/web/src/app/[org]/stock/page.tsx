import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getSessionContext } from '@/features/organizations/server';
import { parseStockParams, StockBrowser, todayIn } from '@/features/stock';
import { getStockAlerts, getStockPage } from '@/features/stock/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('stock');
  return { title: t('title') };
}

/**
 * Салбарын үлдэгдэл. Эхний хуудсыг сервер зурна (2 RPC: жагсаалт + анхааруулга), цааш хөтчөөс шууд.
 * «Өгөгдөл ирээгүй» нь 0-ээс тусдаа. Өртөг харагдахгүй.
 */
export default async function StockPage({ params, searchParams }: PageProps<'/[org]/stock'>) {
  const { org: slug } = await params;
  const sp = (await searchParams) as Record<string, string | string[] | undefined>;
  const ctx = await getSessionContext(slug);
  if (!ctx) notFound();
  const orgId = ctx.organization.id;
  const t = await getTranslations('stock');
  const base = `/${slug}/stock`;

  const alerts = await getStockAlerts(orgId);
  const branches = ctx.branches.filter((b) => alerts.some((a) => a.branch_id === b.id));
  if (!branches.length) return <p className="text-sm text-muted">{t('noBranches')}</p>;

  const s = parseStockParams(
    (k) => {
      const v = sp[k];
      return Array.isArray(v) ? v[0] : v;
    },
    branches.map((b) => b.id),
  );
  const data = await getStockPage(orgId, s);
  const canAdjust = ctx.permissions.includes('stock.adjust') || ctx.branch_permissions.includes('stock.adjust');

  return (
    <StockBrowser
      orgId={orgId}
      base={base}
      branches={branches}
      alerts={alerts}
      initial={s}
      initialData={data}
      today={todayIn('Asia/Ulaanbaatar')}
      canAdjust={canAdjust}
    />
  );
}
