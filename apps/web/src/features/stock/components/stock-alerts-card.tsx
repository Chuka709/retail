import { ChevronRight, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import type { BranchAlert } from '../lib/types';

/**
 * Хянах самбарын үлдэгдлийн анхааруулга (stock_alerts: салбар бүрт нэг мөр, хуудас бүрт нэг RPC).
 * Дууссан/хасах нь улаан, бага нь шар; өгөгдөл ирээгүйг тусад нь (0 гэж тооцохгүй).
 */
export async function StockAlertsCard({ alerts, base }: { alerts: BranchAlert[]; base: string }) {
  const t = await getTranslations('stock');
  const rows = alerts.filter((a) => a.low + a.out + a.negative > 0 || a.tracked > a.with_data);
  const pill = (n: number, key: 'low' | 'out' | 'negative', tone: string) =>
    n ? (
      <span className={`num inline-flex h-6 items-center rounded-full px-2 text-xs font-medium ${tone}`}>
        {t(`alerts.${key}`, { count: n })}
      </span>
    ) : null;

  return (
    <Card className="flex flex-col">
      <div className="flex items-center gap-2 border-b border-border px-5 py-4">
        <TriangleAlert aria-hidden size={18} className="text-warning" />
        <h2 className="text-base font-semibold">{t('alerts.title')}</h2>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">{t('alerts.none')}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((a) => (
            <li key={a.branch_id}>
              <Link
                href={`${base}?branch=${a.branch_id}&status=attention`}
                className="group flex items-center gap-3 px-5 py-3 hover:bg-surface-sunken"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {a.code} · {a.name}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {pill(a.out, 'out', 'bg-danger-bg text-danger')}
                    {pill(a.negative, 'negative', 'bg-danger-bg text-danger')}
                    {pill(a.low, 'low', 'bg-warning-bg text-warning')}
                    {a.tracked > a.with_data ? (
                      <span className="text-xs text-muted">
                        {t('alerts.noData', { count: a.tracked - a.with_data })}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span className="num hidden text-xs text-muted sm:block">
                  {t('alerts.summary', { tracked: a.tracked })}
                </span>
                <ChevronRight aria-hidden size={16} className="text-muted group-hover:text-text" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
