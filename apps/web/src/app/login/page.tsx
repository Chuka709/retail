import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { LoginForm } from '@/features/auth';
import { safeNext } from '@/lib/auth/safe-next';
import { getUser } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('title') };
}

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const { next, error } = await searchParams;
  const nextPath = typeof next === 'string' ? safeNext(next) : undefined;
  const errorCode = error === 'oauth' || error === 'link' ? error : undefined;
  if (await getUser()) redirect(nextPath ?? '/');

  const t = await getTranslations();
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-primary">{t('app.name')}</p>
          <h1 className="text-2xl font-semibold">{t('auth.title')}</h1>
          <p className="text-base text-muted">{t('auth.subtitle')}</p>
        </div>
        <Card className="p-6">
          <LoginForm next={nextPath} otpEnabled={process.env.AUTH_EMAIL_OTP === 'on'} error={errorCode} />
        </Card>
      </div>
    </main>
  );
}
