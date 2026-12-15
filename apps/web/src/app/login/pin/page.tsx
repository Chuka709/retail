import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { PinLoginForm } from '@/features/auth';
import { readPinOrg } from '@/features/auth/server';
import { getUser } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.pin');
  return { title: t('title') };
}

/** Ажилтны нэвтрэлт. ?org=… холбоосоор эсвэл өмнөх нэвтрэлтийн cookie-гоор байгууллага бөглөгдөнө. */
export default async function PinLoginPage({ searchParams }: PageProps<'/login/pin'>) {
  if (await getUser()) redirect('/');
  const { org } = await searchParams;
  const orgSlug = (typeof org === 'string' && /^[a-z0-9-]{3,40}$/.test(org) ? org : undefined) ?? (await readPinOrg());

  const t = await getTranslations();
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-primary">{t('app.name')}</p>
          <h1 className="text-2xl font-semibold">{t('auth.pin.title')}</h1>
          <p className="text-base text-muted">{t('auth.pin.subtitle')}</p>
        </div>
        <Card className="p-6">
          <PinLoginForm org={orgSlug} />
        </Card>
      </div>
    </main>
  );
}
