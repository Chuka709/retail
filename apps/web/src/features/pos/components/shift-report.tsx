'use client';
import { formatMoney } from '@retail/shared/money';
import { useFormatter, useTranslations } from 'next-intl';
import { minor, PAYMENTS, type ShiftReport } from '../lib/money';

/** Ээлжийн тайлан (хаахаас өмнө X, хаасны дараа Z). Хэвлэх боломжтой. */
export function ShiftReportView({ report }: { report: ShiftReport }) {
  const t = useTranslations('pos.shift');
  const tp = useTranslations('pos.payments');
  const format = useFormatter();
  const diff = report.cash_difference == null ? null : minor(report.cash_difference);
  const row = (label: string, value: unknown, strong = false) => (
    <>
      <dt className={strong ? 'font-semibold' : undefined}>{label}</dt>
      <dd className={`num text-right ${strong ? 'font-semibold' : ''}`}>{formatMoney(minor(value))}</dd>
    </>
  );

  return (
    <div className="print-only-area mx-auto flex w-full max-w-sm flex-col gap-3 rounded-md border border-border bg-surface p-4 text-sm">
      <div>
        <p className="text-base font-semibold">{report.status === 'closed' ? t('zTitle') : t('xTitle')}</p>
        <p className="text-xs text-muted">
          {report.branch} · {report.device} · {report.opened_by}
        </p>
        <p className="num text-xs text-muted">
          {format.dateTime(new Date(report.opened_at), { dateStyle: 'short', timeStyle: 'short' })}
          {report.closed_at
            ? ` – ${format.dateTime(new Date(report.closed_at), { dateStyle: 'short', timeStyle: 'short' })}`
            : ''}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-1 border-t border-dashed border-border pt-2">
        <dt>{t('receipts')}</dt>
        <dd className="num text-right">{report.receipts}</dd>
        <dt>{t('returns')}</dt>
        <dd className="num text-right">{report.returns}</dd>
        {row(t('gross'), report.gross)}
        {row(t('discounts'), report.discounts)}
        {row(t('returnsTotal'), report.returns_total)}
        {row(t('net'), report.net, true)}
        {row(t('vat'), report.vat)}
      </dl>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-1 border-t border-dashed border-border pt-2">
        {PAYMENTS.filter((p) => report.by_method[p] != null).map((p) => (
          <div key={p} className="col-span-2 grid grid-cols-2">
            <dt>{tp(p)}</dt>
            <dd className="num text-right">{formatMoney(minor(report.by_method[p]))}</dd>
          </div>
        ))}
      </dl>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-1 border-t border-dashed border-border pt-2">
        {row(t('openingCash'), report.opening_cash)}
        {row(t('expectedCash'), report.expected_cash, true)}
        {report.counted_cash != null ? row(t('countedCash'), report.counted_cash) : null}
        {diff != null ? (
          <>
            <dt>{t('difference')}</dt>
            <dd className={`num text-right font-semibold ${diff === 0 ? 'text-success' : 'text-danger'}`}>
              {formatMoney(diff)}
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}
