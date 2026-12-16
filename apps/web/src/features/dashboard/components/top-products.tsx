'use client';
import { formatNumber } from '@retail/shared/number';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { marginPct, money, toMinorJson } from '../lib/format';
import type { DashTop } from '../lib/types';

/** Шилдэг 10 бараа (цэвэр борлуулалтаар). Ашгийн хувь зөвхөн санхүүгийн эрхтэйд. */
export function TopProducts({ items, finance }: { items: DashTop[]; finance: boolean }) {
  const t = useTranslations('dashboard.top');
  return (
    <Card className="flex flex-col">
      <h2 className="border-b border-border px-5 py-3 text-base font-semibold">{t('title')}</h2>
      {items.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">{t('empty')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted">
              <tr className="border-b border-border">
                <th className="w-10 px-5 py-2 font-medium">#</th>
                <th className="px-2 py-2 font-medium">{t('product')}</th>
                <th className="px-2 py-2 text-right font-medium">{t('qty')}</th>
                <th className="px-2 py-2 text-right font-medium">{t('net')}</th>
                {finance ? <th className="px-5 py-2 text-right font-medium">{t('margin')}</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((x, i) => {
                const m = finance && x.cogs !== null ? marginPct(toMinorJson(x.net), toMinorJson(x.cogs)) : null;
                return (
                  <tr key={x.variant_id}>
                    <td className="num px-5 py-2.5 text-subtle">{i + 1}</td>
                    <td className="max-w-64 px-2 py-2.5">
                      <span className="block truncate font-medium">{x.product_name}</span>
                      <span className="block truncate text-xs text-muted">
                        {x.variant_name ? `${x.variant_name} · ` : ''}
                        {x.sku}
                      </span>
                    </td>
                    <td className="num px-2 py-2.5 text-right">{formatNumber(x.qty)}</td>
                    <td className="num px-2 py-2.5 text-right font-medium">{money(x.net)}</td>
                    {finance ? (
                      <td className="num px-5 py-2.5 text-right text-muted">
                        {m === null ? '–' : `${formatNumber(m)}%`}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
