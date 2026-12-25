'use client';
import { formatNumber } from '@retail/shared/number';
import { Download, RefreshCw, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { createClient } from '@/lib/supabase/browser';
import { type CsvLabels, dashboardCsv } from '../lib/csv';
import { money, moneyShort } from '../lib/format';
import { type DashParams, POLL_MS, rpcArgs, VERSION_MS } from '../lib/params';
import type { DashboardData } from '../lib/types';
import { BarChart, type BarPoint } from './bar-chart';
import { BranchPanel } from './branch-panel';
import { DashboardFilters } from './dashboard-filters';
import { KpiCards } from './kpi-cards';
import { PaymentMix } from './payment-mix';
import { TopProducts } from './top-products';

const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ulaanbaatar', hour: '2-digit', minute: '2-digit' });
const dot = (iso: string) => iso.replaceAll('-', '.');

function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  while (d.getTime() <= end && out.length < 400) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/**
 * Хянах самбар. Эхний өгөгдлийг сервер зурна; цааш хөтчөөс шууд Supabase RPC руу (Vercel функцгүй).
 * Шинэчлэлт: Realtime-гүй. Муж өнөөдрийг агуулж, таб нээлттэй (харагдаж) байвал минут тутам нэг RPC,
 * нуугдсан таб хүсэлт явуулахгүй; «Шинэчлэх» товч гараар. Нэгтгэл серверт минут тутам (pg_cron).
 */
export function DashboardView({
  orgId,
  base,
  params,
  initial,
  branches,
  canExport,
  alerts,
  children,
}: {
  orgId: string;
  base: string;
  params: DashParams;
  initial: DashboardData;
  branches: { id: string; label: string }[];
  canExport: boolean;
  alerts?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTranslations('dashboard');
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const inflight = useRef(false);
  const live = data.to >= data.today;

  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    const { data: d, error } = await createClient().rpc('dashboard', { p_org: orgId, p: rpcArgs(params) });
    inflight.current = false;
    setBusy(false);
    if (error || !d) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setData(d as DashboardData);
    setFetchedAt(Date.now());
  }, [orgId, params]);

  useEffect(() => {
    setFetchedAt(Date.now());
  }, []);

  // Шинэ борлуулалтыг хэдхэн секундэд: жижиг dashboard_version-ийг VERSION_MS тутам асууж, өөрчлөгдсөн
  // үед л бүтэн самбарыг уншина. Нарийвчилсан нэгтгэл (өртөг, цаг) минут тутам тул POLL_MS-ээр мөн уншина.
  const version = useRef<string | null>(null);
  useEffect(() => {
    if (!live) return;
    let last = Date.now();
    const supabase = createClient();
    const full = () => {
      last = Date.now();
      void load();
    };
    const check = async () => {
      if (document.visibilityState !== 'visible' || inflight.current) return;
      if (Date.now() - last >= POLL_MS) return full();
      const { data: v, error } = await supabase.rpc('dashboard_version', {
        p_org: orgId,
        p_branch: params.branchId || null,
      });
      if (error || typeof v !== 'string') return;
      const changed = version.current !== null && version.current !== v;
      version.current = v;
      if (changed) full();
    };
    void check();
    const id = window.setInterval(check, VERSION_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [live, load, orgId, params.branchId]);

  const units = { k: t('units.k'), m: t('units.m'), b: t('units.b') };
  const single = data.from === data.to;
  const byDay = new Map(data.days.map((x) => [x.d, x]));
  const byHour = new Map(data.hours.map((x) => [x.h, x]));
  const has = data.kpi.rows > 0;
  const receiptsSub = (n: number) => t('ranking.receipts', { count: formatNumber(n) });

  const dayPoints: BarPoint[] = eachDay(data.from, data.to).map((d) => {
    const x = byDay.get(d);
    return {
      key: d,
      tick: d.slice(5).replace('-', '.'),
      label: dot(d),
      value: x ? x.net : null,
      display: x ? money(x.net) : '',
      sub: x ? receiptsSub(x.receipts) : undefined,
    };
  });
  const hourPoints: BarPoint[] = Array.from({ length: 24 }, (_, h) => {
    const x = byHour.get(h);
    return {
      key: String(h),
      tick: String(h),
      label: t('trend.hourLabel', { h: String(h).padStart(2, '0') }),
      value: x ? x.net : has ? 0 : null,
      display: x ? money(x.net) : money(0),
      sub: x ? receiptsSub(x.receipts) : undefined,
    };
  });

  const chart = (points: BarPoint[], col: string, aria: string) =>
    has ? (
      <BarChart
        points={points}
        ariaLabel={aria}
        noDataLabel={t('noData')}
        tableLabel={t('trend.table')}
        colLabel={col}
        valueLabel={t('kpi.net')}
        axisMax={(v) => moneyShort(v, units)}
      />
    ) : (
      <p className="py-10 text-center text-sm text-muted">{t('trend.empty')}</p>
    );

  const exportCsv = () => {
    const keys = [
      'period',
      'byDay',
      'byBranch',
      'top',
      'date',
      'branch',
      'code',
      'product',
      'sku',
      'qty',
      'net',
      'receipts',
      'cogs',
      'noData',
    ] as const;
    const labels = Object.fromEntries(keys.map((k) => [k, t(`csv.${k}`)])) as CsvLabels;
    const blob = new Blob([dashboardCsv(data, labels)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dashboard_${data.from}_${data.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{t('title')}</h1>
          <p className="num text-sm text-muted">
            {single ? dot(data.from) : t('period', { from: dot(data.from), to: dot(data.to) })}
            <span className="hidden sm:inline">
              {' · '}
              {t('compared', { from: dot(data.prev_from), to: dot(data.prev_to) })}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted" aria-live="polite" title={live ? t('autoRefresh') : undefined}>
            {failed
              ? t('refreshFailed')
              : busy
                ? t('refreshing')
                : fetchedAt
                  ? t('updatedAt', { time: TIME.format(fetchedAt) })
                  : null}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void load()} disabled={busy}>
            <RefreshCw aria-hidden size={16} className={busy ? 'animate-spin' : undefined} />
            {t('refresh')}
          </Button>
          {canExport ? (
            <Button variant="secondary" size="sm" onClick={exportCsv} disabled={!has}>
              <Download aria-hidden size={16} />
              {t('export')}
            </Button>
          ) : null}
        </div>
      </div>

      <DashboardFilters base={base} params={params} branches={branches} from={data.from} to={data.to} />

      <KpiCards data={data} />
      {data.finance && data.kpi.cost_missing ? (
        <p className="flex items-start gap-2 rounded-sm bg-warning-bg px-3 py-2 text-sm text-text">
          <TriangleAlert aria-hidden size={16} className="mt-0.5 shrink-0 text-warning" />
          {t('kpi.costMissing', { count: formatNumber(data.kpi.cost_missing) })}
        </p>
      ) : null}

      {alerts}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="flex flex-col lg:col-span-2">
          <div className="flex items-baseline justify-between gap-3 border-b border-border px-5 py-3">
            <h2 className="text-base font-semibold">{t('trend.title')}</h2>
            <span className="text-sm text-muted">{single ? t('trend.hourly') : t('trend.daily')}</span>
          </div>
          <div className="px-4 pt-4 pb-3">
            {single
              ? chart(hourPoints, t('trend.hour'), t('trend.hourly'))
              : chart(dayPoints, t('trend.date'), t('trend.daily'))}
          </div>
        </Card>
        <PaymentMix payments={data.payments} />
      </div>

      <BranchPanel branches={data.branches} />

      <div className={single ? 'grid gap-5' : 'grid gap-5 lg:grid-cols-5'}>
        <div className={single ? undefined : 'lg:col-span-3'}>
          <TopProducts items={data.top} finance={data.finance} />
        </div>
        {single ? null : (
          <Card className="flex flex-col lg:col-span-2">
            <h2 className="border-b border-border px-5 py-3 text-base font-semibold">{t('trend.hourlyLoad')}</h2>
            <div className="px-4 pt-4 pb-3">{chart(hourPoints, t('trend.hour'), t('trend.hourlyLoad'))}</div>
          </Card>
        )}
      </div>
      {children}
    </div>
  );
}
