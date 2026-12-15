import { formatNumber } from '@retail/shared/number';

/** Явцын мөр: «Илгээж байна · 12,000 / 50,000». Нийт тодорхойгүй үед зөвхөн текст. */
export function ProgressBar({
  label,
  done,
  total,
  note,
}: {
  label: string;
  done: number;
  total: number;
  note?: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        {total > 0 ? (
          <span className="num text-muted">
            {formatNumber(done)} / {formatNumber(total)}
          </span>
        ) : null}
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={label}
      >
        <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </div>
  );
}
