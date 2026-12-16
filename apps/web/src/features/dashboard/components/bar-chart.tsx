'use client';
import { useState } from 'react';
import { cn } from '@/lib/cn';

export type BarPoint = {
  key: string;
  /** Тэнхлэгийн доорх богино шошго. */
  tick: string;
  /** Tooltip, хүснэгтийн бүтэн шошго. */
  label: string;
  /** null = өгөгдөл ирээгүй (0-ээс тусдаа). */
  value: number | null;
  display: string;
  sub?: string;
};

/**
 * Нэг цувааны баганан график (HTML, шинэ сангүй). Брэндийн үндсэн өнгө, нимгэн багана, суурь шугамаас
 * эхэлж дээд тал нь бөөрөнхий; багануудын хооронд зай. Өгөгдөл ирээгүй өдөр саарал зураас (0-ээс ялгаатай).
 * 366 баганатай үед ч HTML хөнгөн: багана бүрт зөвхөн нэг элемент, нэг tooltip, хулгана/сумны товчоор
 * удирдана; дэлгэц уншигчид хүснэгт (details, нээхэд л зурна).
 */
export function BarChart({
  points,
  ariaLabel,
  noDataLabel,
  tableLabel,
  colLabel,
  valueLabel,
  axisMax,
  ticks = 5,
}: {
  points: BarPoint[];
  ariaLabel: string;
  noDataLabel: string;
  tableLabel: string;
  colLabel: string;
  valueLabel: string;
  axisMax: (max: number) => string;
  ticks?: number;
}) {
  const n = points.length;
  const max = Math.max(0, ...points.map((p) => p.value ?? 0));
  const tickEvery = Math.max(1, Math.ceil(n / ticks));
  const dense = n > 40;
  const [active, setActive] = useState<number | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const cur = active === null ? null : points[active];
  const at = (i: number) => ((i + 0.5) / n) * 100;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <div className="flex w-12 shrink-0 flex-col justify-between pb-6 text-right text-xs text-subtle" aria-hidden>
          <span className="num">{max > 0 ? axisMax(max) : ''}</span>
          <span className="num">{max > 0 ? axisMax(max / 2) : ''}</span>
          <span className="num">0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44">
            <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border" />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
            <ul
              // biome-ignore lint/a11y/noNoninteractiveTabindex: сумны товчоор өдөр/цаг сонгож tooltip үзнэ
              tabIndex={0}
              aria-label={ariaLabel}
              className={cn(
                'absolute inset-0 flex items-end border-b border-border-strong outline-none focus-visible:ring-2 focus-visible:ring-focus',
                dense ? 'gap-px' : 'gap-0.5',
              )}
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setActive(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))));
              }}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive((a) => a ?? n - 1)}
              onBlur={() => setActive(null)}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                if (!step) return;
                e.preventDefault();
                setActive((a) => Math.min(n - 1, Math.max(0, (a ?? n - 1) + step)));
              }}
            >
              {points.map((p, i) =>
                p.value === null ? (
                  <li key={p.key} className="flex flex-1 justify-center">
                    <span className="mb-0.5 h-0.5 w-full max-w-4 rounded-full bg-border-strong" />
                  </li>
                ) : (
                  <li
                    key={p.key}
                    className={cn(
                      dense ? 'flex-1' : 'mx-auto max-w-10 flex-1',
                      'rounded-t-sm bg-primary',
                      active === i && 'opacity-75',
                    )}
                    style={{
                      height: `${max > 0 ? Math.max(0, (p.value / max) * 100) : 0}%`,
                      minHeight: p.value > 0 ? 2 : 0,
                    }}
                  />
                ),
              )}
            </ul>
            {cur ? (
              <span
                role="tooltip"
                aria-live="polite"
                className="pointer-events-none absolute bottom-full z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-sm border border-border bg-surface-raised px-2 py-1 text-xs shadow-card"
                style={{ left: `${Math.min(88, Math.max(12, at(active ?? 0)))}%` }}
              >
                <span className="block text-muted">{cur.label}</span>
                <span className="num block font-semibold text-text">
                  {cur.value === null ? noDataLabel : cur.display}
                </span>
                {cur.sub && cur.value !== null ? <span className="num block text-muted">{cur.sub}</span> : null}
              </span>
            ) : null}
          </div>
          <div className="relative mt-1 h-5 text-xs text-subtle" aria-hidden>
            {points.map((p, i) =>
              i % tickEvery === 0 ? (
                <span
                  key={p.key}
                  className="num absolute -translate-x-1/2 whitespace-nowrap"
                  style={{ left: `${at(i)}%` }}
                >
                  {p.tick}
                </span>
              ) : null,
            )}
          </div>
        </div>
      </div>
      <details className="text-sm" onToggle={(e) => setTableOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-muted hover:text-text">{tableLabel}</summary>
        {tableOpen ? (
          <div className="mt-2 max-h-64 overflow-auto rounded-sm border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-sunken text-left text-muted">
                <tr>
                  <th className="px-3 py-1.5 font-medium">{colLabel}</th>
                  <th className="px-3 py-1.5 text-right font-medium">{valueLabel}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {points.map((p) => (
                  <tr key={p.key}>
                    <td className="px-3 py-1.5">{p.label}</td>
                    <td className="num px-3 py-1.5 text-right">{p.value === null ? noDataLabel : p.display}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </details>
    </div>
  );
}
