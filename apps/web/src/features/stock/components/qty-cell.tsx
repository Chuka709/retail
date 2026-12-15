import { useTranslations } from 'next-intl';
import { cn } from '@/lib/cn';
import { formatQty, milli } from '../lib/qty';
import type { Qty } from '../lib/types';

/** Тоо + нэгж. null бол «Өгөгдөл ирээгүй» (0 биш). Сөрөг бол улаан. */
export function QtyValue({ qty, unit, className }: { qty: Qty | null; unit?: string; className?: string }) {
  const t = useTranslations('stock');
  if (qty == null) return <span className={cn('text-sm text-muted', className)}>{t('noData')}</span>;
  return (
    <span className={cn('num whitespace-nowrap', milli(qty) < 0n && 'text-danger', className)}>
      {formatQty(qty)}
      {unit ? <span className="ml-1 text-muted">{unit}</span> : null}
    </span>
  );
}
