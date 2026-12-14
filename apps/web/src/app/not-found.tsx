import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { buttonClass } from '@/components/ui/button';

export default async function NotFound() {
  const t = await getTranslations('errors');
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="num text-sm font-medium text-muted">404</p>
      <h1 className="text-xl font-semibold">{t('notFound')}</h1>
      <p className="max-w-sm text-base text-muted">{t('notFoundLead')}</p>
      <Link href="/" className={buttonClass('secondary')}>
        {t('home')}
      </Link>
    </main>
  );
}
