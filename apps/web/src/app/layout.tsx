import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { readTheme } from '@/lib/theme';
import '@/styles/globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('app');
  return { title: { default: t('name'), template: `%s · ${t('name')}` }, robots: { index: false } };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f7f9' },
    { media: '(prefers-color-scheme: dark)', color: '#0e1013' },
  ],
};

/** data-theme-г серверээс (cookie) тавьдаг тул ачаалахад анивчихгүй. */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const [theme, t] = await Promise.all([readTheme(), getTranslations('app')]);
  return (
    <html lang="mn" data-theme={theme} suppressHydrationWarning>
      <body className="min-h-dvh bg-bg font-sans text-base text-text antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-sm focus:bg-surface focus:px-3 focus:py-2"
        >
          {t('skipToContent')}
        </a>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
