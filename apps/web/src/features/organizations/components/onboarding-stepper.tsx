import { Check } from 'lucide-react';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { cn } from '@/lib/cn';

type Props = {
  current: 1 | 2 | 3 | 4;
  /** Хамгийн ахисан алхам (organizations.onboarding_step); шинэ бол 1 */
  reached: number;
  slug: string | null;
  /** 2-р алхмыг алгасчихсан бол «Дараа бөглөнө» */
  legalSkipped: boolean;
};

/** Зүүн талын алхмын жагсаалт (мокап: onboarding). Бөглөсөн алхам руу буцаж болно. */
export async function OnboardingStepper({ current, reached, slug, legalSkipped }: Props) {
  const t = await getTranslations('onboarding');
  const steps = [1, 2, 3, 4] as const;
  return (
    <nav aria-label={t('title')}>
      <ol className="flex flex-col gap-1">
        {steps.map((n) => {
          const isCurrent = n === current;
          const done = n < reached && !isCurrent;
          const state = isCurrent
            ? t('stepState.current')
            : n === 2 && legalSkipped && done
              ? t('stepState.later')
              : done
                ? t('stepState.done')
                : t('stepState.todo');
          const reachable = slug !== null && n <= reached && !isCurrent;
          const body = (
            <>
              <span
                aria-hidden
                className={cn(
                  'num flex size-7 shrink-0 items-center justify-center rounded-full border text-sm font-medium',
                  isCurrent && 'border-primary bg-primary text-primary-fg',
                  done && 'border-primary bg-primary-soft text-primary-soft-fg',
                  !isCurrent && !done && 'border-border-strong text-muted',
                )}
              >
                {done ? <Check size={14} strokeWidth={2.5} /> : n}
              </span>
              <span className="flex flex-col">
                <span className={cn('text-base', isCurrent ? 'font-medium text-text' : 'text-text')}>
                  {t(`steps.${n}`)}
                </span>
                <span className="text-sm text-muted">{state}</span>
              </span>
            </>
          );
          return (
            <li key={n}>
              {reachable ? (
                <Link
                  href={`/onboarding/${n}?org=${encodeURIComponent(slug)}`}
                  className="flex items-start gap-3 rounded-sm p-2 hover:bg-surface-sunken"
                >
                  {body}
                </Link>
              ) : (
                <div className="flex items-start gap-3 p-2" aria-current={isCurrent ? 'step' : undefined}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
