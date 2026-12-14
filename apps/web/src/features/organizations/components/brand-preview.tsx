import { BarChart3, LayoutDashboard, Package, Store } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { CSSProperties } from 'react';
import type { Palette } from '@/lib/brand/palette';
import { cn } from '@/lib/cn';

type Mode = 'light' | 'dark';

/** Палитрын утгуудыг (шалгасан hex) CSS хувьсагч болгох. */
export function paletteStyle(p: Palette): CSSProperties {
  const vars: Record<string, string> = {};
  for (const m of ['light', 'dark'] as const) {
    for (const [k, v] of Object.entries(p[m])) vars[`--brand-${m}-${k}`] = v;
  }
  return vars as CSSProperties;
}

/** Мини хянах самбар: цэс, идэвхтэй мөр, товч, тоон карт (мокапын баруун тал). */
export function DashboardMini({
  mode,
  palette,
  name,
  logoUrl,
}: {
  mode: Mode;
  palette: Palette;
  name: string;
  logoUrl: string | null;
}) {
  const t = useTranslations();
  return (
    <div
      data-theme-scope={mode}
      style={paletteStyle(palette)}
      className="overflow-hidden rounded-md border border-border bg-bg text-text"
    >
      <div className="flex">
        <div className="flex w-32 shrink-0 flex-col gap-1 border-r border-border bg-surface p-2">
          <div className="mb-2 flex items-center gap-1.5 px-1.5">
            {logoUrl ? (
              // biome-ignore lint/performance/noImgElement: Storage-ийн жижиг лого, next/image шаардлагагүй
              <img src={logoUrl} alt="" className="size-5 rounded-sm object-contain" />
            ) : (
              <span className="flex size-5 items-center justify-center rounded-sm bg-primary text-xs font-semibold text-primary-fg">
                {name.trim().charAt(0).toUpperCase() || 'A'}
              </span>
            )}
            <span className="truncate text-xs font-medium">{name || '—'}</span>
          </div>
          {[
            [LayoutDashboard, 'nav.dashboard', true],
            [BarChart3, 'nav.sales', false],
            [Package, 'nav.products', false],
            [Store, 'nav.branches', false],
          ].map(([Icon, key, active]) => {
            const I = Icon as typeof Store;
            return (
              <span
                key={key as string}
                className={cn(
                  'flex items-center gap-1.5 rounded-sm px-1.5 py-1 text-xs',
                  active ? 'bg-primary-soft font-medium text-primary-soft-fg' : 'text-muted',
                )}
              >
                <I aria-hidden size={12} />
                {t(key as 'nav.dashboard')}
              </span>
            );
          })}
        </div>
        <div className="flex flex-1 flex-col gap-2 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">{t('onboarding.brand.previewNav')}</span>
            <span className="rounded-sm bg-primary px-2 py-1 text-xs font-medium text-primary-fg">
              {t('onboarding.brand.previewButton')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {['dashboard.salesToday', 'dashboard.receipts'].map((k) => (
              <div key={k} className="rounded-sm border border-border bg-surface p-2">
                <div className="truncate text-xs text-muted">{t(k as 'dashboard.receipts')}</div>
                <div className="text-sm text-subtle">{t('dashboard.noData')}</div>
              </div>
            ))}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-sunken">
            <div className="h-full w-3/5 rounded-full bg-primary" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** 58 мм кассын баримт: хар цагаан хэвлэгддэг тул брэндийн өнгө орохгүй. */
export function ReceiptMini({ name, footer }: { name: string; footer: string }) {
  return (
    <div
      data-theme-scope="light"
      aria-hidden
      className="mx-auto w-48 rounded-sm border border-border bg-surface px-3 py-4 font-mono text-xs leading-5 text-text shadow-card"
    >
      <div className="text-center font-semibold">{name || '—'}</div>
      <div className="my-2 border-t border-dashed border-border-strong" />
      <div className="flex justify-between">
        <span>Талх</span>
        <span className="num">2,500₮</span>
      </div>
      <div className="flex justify-between">
        <span>Сүү 1л</span>
        <span className="num">4,200₮</span>
      </div>
      <div className="my-2 border-t border-dashed border-border-strong" />
      <div className="flex justify-between font-semibold">
        <span>Нийт</span>
        <span className="num">6,700₮</span>
      </div>
      {footer ? <p className="mt-3 text-center break-words whitespace-pre-line">{footer}</p> : null}
    </div>
  );
}
