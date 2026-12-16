import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { DashboardView, OnboardingChecklist, parseDashParams } from '@/features/dashboard';
import { getDashboard, hasAnySales } from '@/features/dashboard/server';
import { getSessionContext } from '@/features/organizations/server';
import { getStockAlerts, StockAlertsCard } from '@/features/stock/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard');
  return { title: t('title') };
}

/**
 * Хянах самбар (1.7). Нэгтгэлийн хүснэгтээс нэг RPC (public.dashboard) + үлдэгдлийн анхааруулга.
 * «Өгөгдөл ирээгүй» нь 0₮-өөс тусдаа. Өртөг/ашиг зөвхөн reports.finance.view эрхтэйд.
 */
export default async function DashboardPage({ params, searchParams }: PageProps<'/[org]/dashboard'>) {
  const { org: slug } = await params;
  const sp = (await searchParams) as Record<string, string | string[] | undefined>;
  const ctx = await getSessionContext(slug); // layout-тай нэг cache — DB-д дахин очихгүй
  if (!ctx) notFound();
  const t = await getTranslations();
  const has = (p: string) => ctx.permissions.includes(p) || ctx.branch_permissions.includes(p);
  const base = `/${slug}/dashboard`;
  const branchCount = ctx.branches.length;

  const s = parseDashParams(
    (k) => {
      const v = sp[k];
      return Array.isArray(v) ? v[0] : v;
    },
    ctx.branches.map((b) => b.id),
  );
  const [alerts, dash] = await Promise.all([
    has('stock.view') ? getStockAlerts(ctx.organization.id) : Promise.resolve([]),
    has('dashboard.view') ? getDashboard(ctx.organization.id, s) : Promise.resolve(null),
  ]);
  const alertsCard = alerts.length ? <StockAlertsCard alerts={alerts} base={`/${slug}/stock`} /> : null;
  // Сонгосон хугацаа хоосон ч өмнө нь борлуулалт орсон бол эхлэх алхмыг харуулахгүй.
  const hasSales = dash?.data
    ? dash.data.kpi.rows > 0 || dash.data.prev.rows > 0 || (await hasAnySales(ctx.organization.id))
    : false;
  const checklist =
    hasSales && branchCount > 0 ? null : (
      <OnboardingChecklist
        items={[
          { key: 'branch', done: branchCount > 0 },
          { key: 'products', done: false },
          { key: 'members', done: false },
          { key: 'pos', done: false },
          { key: 'report', done: false },
        ]}
      />
    );

  if (!dash?.data) {
    const msg = !dash || dash.error === 'noAccess' ? t('dashboard.noAccess') : t(`errors.${dash.error}`);
    return (
      <div className="mx-auto flex max-w-6xl flex-col gap-6">
        <h1 className="text-xl font-semibold">{t('dashboard.title')}</h1>
        <Card className="px-5 py-6 text-sm text-muted">{msg}</Card>
        {alertsCard}
      </div>
    );
  }

  return (
    <DashboardView
      key={JSON.stringify(s)}
      orgId={ctx.organization.id}
      base={base}
      params={s}
      initial={dash.data}
      branches={ctx.branches.map((b) => ({ id: b.id, label: `${b.code} · ${b.name}` }))}
      canExport={has('reports.view')}
      alerts={alertsCard}
    >
      {checklist}
    </DashboardView>
  );
}
