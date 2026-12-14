import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { buttonClass } from '@/components/ui/button';
import { logoutAction } from '@/features/auth';
import { ThemeSwitch } from '@/features/settings';
import { readTheme } from '@/lib/theme';

export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const [t, theme] = await Promise.all([getTranslations(), readTheme()]);
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 sm:px-6">
        <span className="text-base font-semibold">{t('app.name')}</span>
        <div className="flex items-center gap-2">
          <ThemeSwitch value={theme} />
          <form action={logoutAction}>
            <button type="submit" className={buttonClass('ghost', 'sm')}>
              {t('auth.logout')}
            </button>
          </form>
        </div>
      </header>
      {children}
    </div>
  );
}
