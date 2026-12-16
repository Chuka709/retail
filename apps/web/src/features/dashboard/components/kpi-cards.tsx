'use client';
import { formatMoney, toMinor } from '@retail/shared/money';
import { formatNumber } from '@retail/shared/number';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { avgMinor, deltaPct, marginPct, money, toMinorJson, wholeMinor } from '../lib/format';
import type { DashboardData } from '../lib/types';

/** Өмнөх үетэй харьцуулсан өөрчлөлт: өнгө + сум + үг (өнгө ганцаараа утга илэрхийлэхгүй). */
export function Delta({ pct }: { pct: number | null }) {
  const t = useTranslations('dashboard.delta');
  if (pct === null) return <span className="text-xs text-subtle">{t('none')}</span>;
  const abs = formatNumber(Math.abs(pct));
  if (pct === 0)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted">
        <Minus aria-hidden size={14} />
        {t('flat')}
      </span>
    );
  const up = pct > 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn('num inline-flex items-center gap-0.5 text-xs font-medium', up ? 'text-success' : 'text-danger')}
    >
      <Icon aria-hidden size={14} />
      {t(up ? 'up' : 'down', { pct: abs })}
    </span>
  );
}

function Kpi({
  label,
  value,
  delta,
  note,
  noData,
  prev,
}: {
  label: string;
  value: string | null;
  delta: number | null;
  note?: string | null;
  noData: string;
  /** Энэ хугацаа хоосон үед өмнөх ижил хугацааны утга («Өмнө: 45,300₮»). */
  prev?: string | null;
}) {
  return (
    <Card className="flex min-w-0 flex-col gap-1 p-4">
      <span className="text-sm text-muted">{label}</span>
      {value === null ? (
        <>
          <span className="text-md text-subtle">{noData}</span>
          {prev ? <span className="num text-xs text-muted">{prev}</span> : null}
        </>
      ) : (
        <>
          <span className="num truncate text-lg font-semibold text-text sm:text-xl">{value}</span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Delta pct={delta} />
            {note ? <span className="num text-xs text-muted">{note}</span> : null}
          </span>
        </>
      )}
    </Card>
  );
}

export function KpiCards({ data }: { data: DashboardData }) {
  const t = useTranslations('dashboard');
  const noData = t('noData');
  const k = data.kpi;
  const p = data.prev;
  const has = k.rows > 0;
  const prevHas = p.rows > 0;
  const avg = avgMinor(k.net, k.receipts);
  const prevAvg = avgMinor(p.net, p.receipts);
  const finance = data.finance && k.cogs !== null;
  // Мөнгийг бүхэл «мөнгө»-өөр хасна (float-оор биш).
  const profit = finance && k.cogs !== null ? toMinorJson(k.net) - toMinorJson(k.cogs) : null;
  const prevProfit = finance && p.cogs !== null ? toMinorJson(p.net) - toMinorJson(p.cogs) : null;
  const margin = profit !== null ? marginPct(toMinorJson(k.net), toMinorJson(k.net) - profit) : null;
  // Энэ хугацаа хоосон ч өмнөх хугацаанд өгөгдөл байвал түүнийг жижгээр харуулна (хоосон 0 биш гэдгийг ойлгуулна).
  const before = (v: string | null) => (!has && prevHas && v !== null ? t('kpi.prevValue', { value: v }) : null);

  return (
    <section
      aria-label={t('title')}
      className={cn('grid grid-cols-2 gap-3 sm:gap-4', finance ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}
    >
      <Kpi
        label={t('kpi.net')}
        value={has ? money(k.net) : null}
        delta={deltaPct(k.net, p.net, prevHas)}
        note={has && k.returns ? t('kpi.returns', { amount: money(k.returns) }) : null}
        noData={noData}
        prev={before(money(p.net))}
      />
      <Kpi
        label={t('kpi.receipts')}
        value={has ? formatNumber(k.receipts) : null}
        delta={deltaPct(k.receipts, p.receipts, prevHas)}
        noData={noData}
        prev={before(formatNumber(p.receipts))}
      />
      <Kpi
        label={t('kpi.avgReceipt')}
        value={has ? formatMoney(wholeMinor(avg ?? toMinor(0))) : null}
        delta={avg !== null && prevAvg !== null ? deltaPct(avg, prevAvg, prevHas) : null}
        noData={noData}
        prev={before(prevAvg !== null ? formatMoney(wholeMinor(prevAvg)) : null)}
      />
      <Kpi
        label={t('kpi.items')}
        value={has ? formatNumber(k.items_qty) : null}
        delta={deltaPct(k.items_qty, p.items_qty, prevHas)}
        noData={noData}
        prev={before(formatNumber(p.items_qty))}
      />
      {finance ? (
        <div className="col-span-2 lg:col-span-1">
          <Kpi
            label={t('kpi.grossProfit')}
            value={has && profit !== null ? formatMoney(wholeMinor(toMinor(profit))) : null}
            delta={profit !== null ? deltaPct(profit, prevProfit, prevHas) : null}
            note={margin !== null ? t('kpi.margin', { pct: formatNumber(margin) }) : null}
            noData={noData}
            prev={before(prevProfit !== null ? formatMoney(wholeMinor(toMinor(prevProfit))) : null)}
          />
        </div>
      ) : null}
    </section>
  );
}
