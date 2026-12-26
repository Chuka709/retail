'use client';
import { formatMoney } from '@retail/shared/money';
import { LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';
import { minor } from '../lib/money';

type Report = {
  sales: { branch: string; count: number; total: number | string }[];
  negative: { branch: string; sku: string; name: string; qty: number | string }[];
};

/** Сүүлийн 7 хоногт синк хийгдсэн офлайн борлуулалт ба одоо сөрөг үлдэгдэлтэй бараа (тооллогоор засна). */
export function OfflineReport({ orgId }: { orgId: string }) {
  const t = useTranslations('pos.offline');
  const te = useTranslations('errors');
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    createClient()
      .rpc('pos_offline_report', { p_org: orgId })
      .then(({ data: d, error: err }) => {
        if (stop) return;
        if (err) setError(te(errorKey(err)));
        else setData(d as Report);
      });
    return () => {
      stop = true;
    };
  }, [orgId, te]);

  if (error)
    return (
      <p className="text-sm text-danger" role="alert">
        {error}
      </p>
    );
  if (!data)
    return (
      <p className="flex items-center gap-1.5 text-sm text-muted">
        <LoaderCircle aria-hidden size={14} className="animate-spin motion-reduce:animate-none" />
        {t('loading')}
      </p>
    );

  return (
    <Card className="flex flex-col gap-4 p-4 text-sm">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">{t('reportTitle')}</h2>
        <p className="text-muted">{t('reportLead')}</p>
      </div>
      {data.sales.length === 0 ? (
        <p className="text-muted">{t('noOfflineSales')}</p>
      ) : (
        <table className="w-full text-left">
          <thead className="border-b border-border text-muted">
            <tr>
              <th className="py-1 pr-2 font-medium">{t('branch')}</th>
              <th className="py-1 pr-2 text-right font-medium">{t('count')}</th>
              <th className="py-1 text-right font-medium">{t('total')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.sales.map((s) => (
              <tr key={s.branch}>
                <td className="py-1 pr-2">{s.branch}</td>
                <td className="num py-1 pr-2 text-right">{s.count}</td>
                <td className="num py-1 text-right">{formatMoney(minor(s.total))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">{t('negativeTitle')}</h3>
        {data.negative.length === 0 ? (
          <p className="text-muted">{t('noNegative')}</p>
        ) : (
          <>
            <p className="text-muted">{t('negativeLead')}</p>
            <table className="w-full text-left">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="py-1 pr-2 font-medium">{t('branch')}</th>
                  <th className="py-1 pr-2 font-medium">{t('product')}</th>
                  <th className="py-1 text-right font-medium">{t('balance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.negative.map((n) => (
                  <tr key={`${n.branch}-${n.sku}`}>
                    <td className="py-1 pr-2">{n.branch}</td>
                    <td className="py-1 pr-2">
                      {n.name} <span className="num text-muted">{n.sku}</span>
                    </td>
                    <td className="num py-1 text-right text-danger">{String(n.qty).replace(/\.?0+$/, '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </Card>
  );
}
