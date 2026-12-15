import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import type { StockStatus } from '../lib/types';

const TONE: Record<StockStatus, string> = {
  ok: 'bg-success-bg text-success',
  low: 'bg-warning-bg text-warning',
  out: 'bg-danger-bg text-danger',
  negative: 'bg-danger-bg text-danger',
  nodata: 'bg-surface-sunken text-muted',
};

/** Үлдэгдлийн төлөв. «Өгөгдөл ирээгүй» нь 0-ээс ялгаатай (саарал, цэггүй). */
export function StatusBadge({ status }: { status: StockStatus }) {
  const t = useTranslations('stock.status');
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
        TONE[status],
      )}
    >
      {status === 'nodata' ? null : <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {t(status)}
    </span>
  );
}
