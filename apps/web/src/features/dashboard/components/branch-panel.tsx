'use client';
import { formatNumber } from '@retail/shared/number';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useState, useSyncExternalStore } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { deltaPct, money } from '../lib/format';
import type { DashBranch } from '../lib/types';
import type { MapBranch } from './branch-map';
import { Delta } from './kpi-cards';

const BranchMap = dynamic(() => import('./branch-map'), {
  ssr: false,
  loading: () => <div className="h-80 w-full animate-pulse rounded-sm bg-surface-sunken lg:h-96" />,
});

const LG = '(min-width: 1024px)';
function useIsLg(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const q = window.matchMedia(LG);
      q.addEventListener('change', cb);
      return () => q.removeEventListener('change', cb);
    },
    () => window.matchMedia(LG).matches,
    () => false,
  );
}

/**
 * Салбарын ранк + газрын зураг. Утсан дээр «Жагсаалт / Газрын зураг» таб (зураг зөвхөн сонгоход ачаална),
 * том дэлгэцэнд хажуу хажуудаа. Өгөгдөл ирээгүй салбар 0₮ биш, тусдаа тэмдэглэгээтэй, жагсаалтын төгсгөлд.
 */
export function BranchPanel({ branches }: { branches: DashBranch[] }) {
  const t = useTranslations('dashboard');
  const [tab, setTab] = useState<'list' | 'map'>('list');
  const isLg = useIsLg();
  const max = Math.max(0, ...branches.map((b) => b.net ?? 0));
  const located: MapBranch[] = branches
    .filter((b) => b.lat !== null && b.lng !== null)
    .map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
      lat: b.lat as number,
      lng: b.lng as number,
      net: b.has_data ? b.net : null,
      text: b.has_data && b.net !== null ? money(b.net) : t('noData'),
    }));
  const showMap = isLg || tab === 'map';

  // Ганц салбартай байсан ч байршлыг нь газрын зураг дээр харуулна.
  const withMap = branches.length > 0;

  return (
    <Card className="flex flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <h2 className="text-base font-semibold">{t('ranking.title')}</h2>
        {withMap ? (
          <div className="flex rounded-sm border border-border p-0.5 lg:hidden" role="tablist">
            {(['list', 'map'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn(
                  'h-8 rounded-sm px-3 text-sm',
                  tab === k ? 'bg-primary-soft font-medium text-primary-soft-fg' : 'text-muted hover:text-text',
                )}
              >
                {t(`ranking.${k}`)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {branches.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">{t('ranking.empty')}</p>
      ) : (
        <div className={cn('grid', withMap && 'lg:grid-cols-2 lg:divide-x lg:divide-border')}>
          <ol className={cn('max-h-96 overflow-auto', withMap && tab === 'map' && 'hidden lg:block')}>
            {branches.map((b, i) => {
              const pct = b.has_data && b.net !== null && max > 0 ? Math.max(0, (b.net / max) * 100) : 0;
              return (
                <li key={b.id} className="flex items-center gap-3 border-b border-border px-5 py-3 last:border-b-0">
                  <span className="num w-6 shrink-0 text-right text-sm text-subtle">{b.has_data ? i + 1 : '–'}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-medium">
                        {b.code} · {b.name}
                      </span>
                      {b.has_data && b.net !== null ? (
                        <span className="num shrink-0 font-semibold">{money(b.net)}</span>
                      ) : (
                        <span className="shrink-0 text-sm text-subtle">{t('noData')}</span>
                      )}
                    </span>
                    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-sunken" aria-hidden>
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                    </span>
                    {b.has_data && b.net !== null ? (
                      <span className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                        <span className="num">{t('ranking.receipts', { count: formatNumber(b.receipts ?? 0) })}</span>
                        <Delta pct={deltaPct(b.net, b.prev_net, b.prev_has_data)} />
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ol>
          {withMap ? (
            <div className={cn('p-3', tab === 'list' && 'hidden lg:block')}>
              {located.length === 0 ? (
                <p className="px-2 py-6 text-sm text-muted">{t('ranking.noLocation')}</p>
              ) : showMap ? (
                <>
                  <BranchMap items={located} label={t('ranking.mapLabel')} />
                  <p className="mt-2 px-1 text-xs text-muted">{t('ranking.legend')}</p>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
