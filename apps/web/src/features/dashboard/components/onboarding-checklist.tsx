import { CheckCircle2, Circle } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/cn';

type Item = { key: 'branch' | 'products' | 'members' | 'pos' | 'report'; done: boolean };

/** Шинэ байгууллагын «Эхлэх алхмууд». Холбоосууд дараагийн шатанд (хуудсууд бэлэн болоход). */
export async function OnboardingChecklist({ items }: { items: Item[] }) {
  const t = await getTranslations('dashboard.checklist');
  const done = items.filter((i) => i.done).length;
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-md font-semibold">{t('title')}</h2>
          <p className="text-sm text-muted">{t('lead')}</p>
        </div>
        <span className="num text-sm text-muted">
          {done}/{items.length}
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-valuenow={done}
        aria-label={t('title')}
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      <ul className="flex flex-col">
        {items.map(({ key, done: d }) => (
          <li key={key} className="flex items-center gap-3 border-t border-border py-3 first:border-t-0">
            {d ? (
              <CheckCircle2 aria-hidden size={18} className="text-success" />
            ) : (
              <Circle aria-hidden size={18} className="text-subtle" />
            )}
            <span className={cn('flex-1 text-base', d && 'text-muted line-through')}>{t(key)}</span>
            {d ? null : <span className="text-sm text-subtle">{t('soon')}</span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
