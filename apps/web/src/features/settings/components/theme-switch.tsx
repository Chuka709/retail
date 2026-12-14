'use client';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useOptimistic, useTransition } from 'react';
import { cn } from '@/lib/cn';
import { setThemeAction } from '../server/actions';

type Theme = 'light' | 'dark' | 'system';
const ITEMS: { value: Theme; Icon: typeof Sun }[] = [
  { value: 'light', Icon: Sun },
  { value: 'dark', Icon: Moon },
  { value: 'system', Icon: Monitor },
];

/** Сонголт cookie + profiles.theme-д. html[data-theme]-ийг шууд сольж, сервер дараа нь баталгаажуулна. */
export function ThemeSwitch({ value }: { value: Theme }) {
  const t = useTranslations('theme');
  const [optimistic, setOptimistic] = useOptimistic(value);
  const [, startTransition] = useTransition();

  return (
    <fieldset className="inline-flex rounded-sm border border-border bg-surface-sunken p-0.5">
      <legend className="sr-only">{t('label')}</legend>
      {ITEMS.map(({ value: v, Icon }) => (
        <label
          key={v}
          title={t(v)}
          className={cn(
            'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm text-muted',
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus',
            optimistic === v && 'bg-surface text-text shadow-card',
          )}
        >
          <input
            type="radio"
            name="theme"
            value={v}
            checked={optimistic === v}
            className="sr-only"
            onChange={() =>
              startTransition(async () => {
                setOptimistic(v);
                document.documentElement.dataset.theme = v;
                await setThemeAction(v);
              })
            }
          />
          <Icon aria-hidden size={16} />
          <span className="sr-only">{t(v)}</span>
        </label>
      ))}
    </fieldset>
  );
}
