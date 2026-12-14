'use client';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/** Алдааны дэлгэрэнгүйг хэрэглэгчид харуулахгүй (digest-ийг л лог дээр хайна). */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('errors');
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-xl font-semibold">{t('generic')}</h1>
      {error.digest ? <p className="num text-sm text-subtle">#{error.digest}</p> : null}
      <Button variant="secondary" onClick={reset}>
        {t('retry')}
      </Button>
    </main>
  );
}
