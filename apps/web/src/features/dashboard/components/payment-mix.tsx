'use client';
import { formatNumber } from '@retail/shared/number';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { money, toMinorJson } from '../lib/format';
import { PAYMENT_METHODS } from '../lib/types';

/** Төлбөрийн хэлбэрийн бүтэц: нэг өнгийн хэвтээ баганууд (ангиллын олон өнгө хэрэггүй), шошго + дүн + хувь. */
export function PaymentMix({ payments }: { payments: Record<string, number> }) {
  const t = useTranslations('dashboard.payments');
  const rows = Object.entries(payments)
    .map(([k, v]) => ({ k, minor: toMinorJson(v), v }))
    .filter((r) => r.minor > 0)
    .sort((a, b) => b.minor - a.minor);
  const total = rows.reduce((s, r) => s + r.minor, 0);
  const label = (k: string) => ((PAYMENT_METHODS as readonly string[]).includes(k) ? t(k) : k);

  return (
    <Card className="flex flex-col">
      <h2 className="border-b border-border px-5 py-3 text-base font-semibold">{t('title')}</h2>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3 px-5 py-4">
          {rows.map((r) => {
            const pct = total > 0 ? (r.minor / total) * 100 : 0;
            return (
              <li key={r.k} className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span>{label(r.k)}</span>
                  <span className="num">
                    <span className="font-medium">{money(r.v)}</span>
                    <span className="ml-2 text-muted">{formatNumber(Math.round(pct * 10) / 10)}%</span>
                  </span>
                </span>
                <span className="block h-2 overflow-hidden rounded-full bg-surface-sunken" aria-hidden>
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
