'use client';
import { formatMoney, toMinor } from '@retail/shared/money';
import { useFormatter, useTranslations } from 'next-intl';
import { minor, type ReceiptData } from '../lib/money';

/**
 * Хэвлэх баримт (58/80 мм). Дэлгэцэнд карт шиг, хэвлэхэд зөвхөн энэ хэсэг (globals.css `.print-only-area`).
 * И-баримтын QR, сугалааны дугаар worker (2-р шат) бэлэн болсны дараа нэмэгдэнэ.
 */
export function Receipt({ data }: { data: ReceiptData }) {
  const t = useTranslations('pos.receipt');
  const tp = useTranslations('pos.payments');
  const format = useFormatter();
  const isReturn = data.kind === 'return';
  const change = data.payments.reduce(
    (s, p) => (p.method === 'cash' && p.tendered != null ? s + (minor(p.tendered) - minor(p.amount)) : s),
    0,
  );

  return (
    <div className="print-only-area mx-auto flex w-full max-w-xs flex-col gap-2 rounded-md border border-border bg-surface p-4 text-sm">
      <div className="text-center">
        <p className="text-base font-semibold">{data.org.name}</p>
        <p className="text-xs text-muted">{data.org.legal_name}</p>
        {data.org.registry_no ? (
          <p className="num text-xs text-muted">{t('registry', { no: data.org.registry_no })}</p>
        ) : null}
        <p className="text-xs text-muted">
          {data.branch.code} · {data.branch.name}
        </p>
        {data.branch.address ? <p className="text-xs text-muted">{data.branch.address}</p> : null}
      </div>
      <div className="border-t border-dashed border-border pt-2 text-xs">
        <p className="font-medium">{isReturn ? t('returnTitle') : t('saleTitle')}</p>
        <p className="num">
          {t('no')}: {data.receipt_no ?? '—'}
        </p>
        {isReturn && data.original_receipt_no ? (
          <p className="num">{t('original', { no: data.original_receipt_no })}</p>
        ) : null}
        <p className="num">{format.dateTime(new Date(data.sold_at), { dateStyle: 'short', timeStyle: 'short' })}</p>
        {data.cashier ? <p>{t('cashier', { name: data.cashier })}</p> : null}
      </div>
      <table className="w-full border-t border-dashed border-border text-xs">
        <tbody>
          {data.items.map((i) => (
            <tr key={i.line_no} className="align-top">
              <td className="py-1 pr-2">
                <span className="block">{i.name}</span>
                <span className="num text-muted">
                  {String(i.qty).replace(/\.?0+$/, '')} × {formatMoney(minor(i.unit_price), { symbol: false })}
                  {minor(i.discount_amount) > 0 ? ` − ${formatMoney(minor(i.discount_amount), { symbol: false })}` : ''}
                </span>
              </td>
              <td className="num py-1 text-right whitespace-nowrap">{formatMoney(minor(i.line_total))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5 border-t border-dashed border-border pt-2 text-xs">
        {minor(data.discount_total) > 0 ? (
          <>
            <dt>{t('discount')}</dt>
            <dd className="num text-right">{formatMoney(minor(data.discount_total))}</dd>
          </>
        ) : null}
        <dt className="text-sm font-semibold">{isReturn ? t('refundTotal') : t('total')}</dt>
        <dd className="num text-right text-sm font-semibold">{formatMoney(minor(data.total))}</dd>
        {data.offline ? null : (
          <>
            <dt>{t('vat')}</dt>
            <dd className="num text-right">{formatMoney(minor(data.vat_total))}</dd>
          </>
        )}
        {minor(data.city_tax_total) > 0 ? (
          <>
            <dt>{t('cityTax')}</dt>
            <dd className="num text-right">{formatMoney(minor(data.city_tax_total))}</dd>
          </>
        ) : null}
        {data.payments.map((p) => (
          <div key={p.method} className="col-span-2 grid grid-cols-2">
            <dt>{tp(p.method)}</dt>
            <dd className="num text-right">{formatMoney(minor(p.tendered ?? p.amount))}</dd>
          </div>
        ))}
        {change > 0 ? (
          <>
            <dt>{t('change')}</dt>
            <dd className="num text-right">{formatMoney(toMinor(change))}</dd>
          </>
        ) : null}
      </dl>
      {data.offline ? (
        <p className="border-t border-dashed border-border pt-2 text-center text-xs">{t('offlineNote')}</p>
      ) : null}
      <p className="border-t border-dashed border-border pt-2 text-center text-xs text-muted">{t('thanks')}</p>
    </div>
  );
}
