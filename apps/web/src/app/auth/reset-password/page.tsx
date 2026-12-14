import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { ResetPasswordForm } from '@/features/auth';
import { getUser } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth');
  return { title: t('resetTitle') };
}

/** Сэргээх холбоосоор (/auth/confirm) сешн үүссэний дараа шинэ нууц үг. */
export default async function ResetPasswordPage() {
  const user = await getUser();
  if (!user) redirect('/login?error=link');
  if (user.isStaff) redirect('/');

  const t = await getTranslations('auth');
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">{t('resetTitle')}</h1>
          <p className="text-base text-muted">{t('resetLead')}</p>
        </div>
        <Card className="p-6">
          <ResetPasswordForm />
        </Card>
      </div>
    </main>
  );
}
