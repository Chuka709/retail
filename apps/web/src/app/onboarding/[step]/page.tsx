import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Card } from '@/components/ui/card';
import { BasicsForm, BrandForm, ContactsForm, LegalForm, OnboardingStepper } from '@/features/organizations';
import { getOnboardingOrg } from '@/features/organizations/server';
import { cn } from '@/lib/cn';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('onboarding');
  return { title: t('title') };
}

/**
 * /onboarding/1 — шинэ байгууллага. /onboarding/{n}?org={slug} — үргэлжлүүлэх/засах.
 * Алхам бүр серверт хадгалагдана (save_onboarding_step); алгасаж урагшлахгүй.
 */
export default async function OnboardingStepPage({ params, searchParams }: PageProps<'/onboarding/[step]'>) {
  const [{ step: raw }, { org: orgParam }] = await Promise.all([params, searchParams]);
  const step = Number(raw);
  if (![1, 2, 3, 4].includes(step)) notFound();
  const current = step as 1 | 2 | 3 | 4;
  const slug = typeof orgParam === 'string' ? orgParam : null;

  const org = slug ? await getOnboardingOrg(slug) : null;
  if (slug && !org) notFound();
  if (!org && current !== 1) redirect('/onboarding/1');
  if (org && org.status !== 'onboarding') redirect(`/${org.slug}/dashboard`);
  if (org && current > org.onboarding_step) redirect(`/onboarding/${org.onboarding_step}?org=${org.slug}`);

  const t = await getTranslations('onboarding');
  const form = !org ? (
    <BasicsForm initial={null} />
  ) : current === 1 ? (
    <BasicsForm initial={org} />
  ) : current === 2 ? (
    <LegalForm org={org} />
  ) : current === 3 ? (
    <ContactsForm org={{ ...org, contacts: org.contacts ?? {}, address: org.address ?? {} }} />
  ) : (
    <BrandForm org={{ ...org, branding: org.branding ?? {} }} />
  );

  return (
    <main
      id="main"
      className="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-4 py-8 sm:px-6 md:grid-cols-[15rem_minmax(0,1fr)]"
    >
      <aside className="flex flex-col gap-4">
        <div>
          <p className="text-sm text-muted num">{t('stepOf', { step: current })}</p>
          <p className="text-md font-semibold">{t('title')}</p>
          <p className="text-sm text-muted">{t('subtitle')}</p>
        </div>
        <OnboardingStepper
          current={current}
          reached={org?.onboarding_step ?? 1}
          slug={org?.slug ?? null}
          legalSkipped={!!org && org.onboarding_step > 2 && !org.registry_no}
        />
      </aside>
      <Card className={cn('p-6 sm:p-8', current !== 4 && 'max-w-2xl')}>{form}</Card>
    </main>
  );
}
