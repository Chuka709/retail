import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { OnboardingChecklist, StatCard } from '@/features/dashboard';
import { getSessionContext } from '@/features/organizations/server';
import { getStockAlerts, StockAlertsCard } from '@/features/stock/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('title') };
}

/**
 * Хянах самбарын эхлэл. Борлуулалтын тоо daily_aggregates-аас 1-р шатны дараагийн ажлаар ирнэ;
 * одоогоор өгөгдөлгүй тул «Өгөгдөл ирээгүй» гэж харуулна (0₮ гэж хуурамч тоо гаргахгүй).
 */
export default async function DashboardPage({ params }: PageProps<'/[org]/dashboard'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug); // layout-тай нэг cache — DB-д дахин очихгүй
  if (!ctx) notFound();
  const t = await getTranslations('dashboard');
  const noData = t('noData');
  const branches = ctx.branches.length;
  const canStock = ctx.permissions.includes('stock.view') || ctx.branch_permissions.includes('stock.view');
  const alerts = canStock ? await getStockAlerts(ctx.organization.id) : [];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <h1 className="text-xl font-semibold">{t('title')}</h1>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('title')}>
        <StatCard label={t('salesToday')} value={null} noDataLabel={noData} />
        <StatCard label={t('receipts')} value={null} noDataLabel={noData} />
        <StatCard label={t('avgReceipt')} value={null} noDataLabel={noData} />
        <StatCard label={t('branches')} value={branches > 0 ? String(branches) : null} noDataLabel={noData} />
      </section>
      {alerts.length ? <StockAlertsCard alerts={alerts} base={`/${slug}/stock`} /> : null}
      <OnboardingChecklist
        items={[
          { key: 'branch', done: branches > 0 },
          { key: 'products', done: false },
          { key: 'members', done: false },
          { key: 'pos', done: false },
          { key: 'report', done: false },
        ]}
      />
    </div>
  );
}
