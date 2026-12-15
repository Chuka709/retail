import { Building2, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { buttonClass } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { logoutAction } from '@/features/auth';
import { getMyOrganizations } from '@/features/organizations/server';
import { getUser } from '@/lib/supabase/server';

/**
 * Нүүр: байгууллагагүй → бүртгэл; ганц идэвхтэй → самбар; бусад үед сонгох жагсаалт.
 * Нэвтрээгүй хэрэглэгчийг proxy.ts /login руу явуулна.
 */
export default async function HomePage() {
  const [orgs, user] = await Promise.all([getMyOrganizations(), getUser()]);
  if (orgs.length === 0 && user?.isStaff) return <StaffNoAccess />;
  if (orgs.length === 0) redirect('/onboarding/1');
  const [only] = orgs;
  if (orgs.length === 1 && only) {
    redirect(
      only.status === 'onboarding'
        ? `/onboarding/${Math.min(only.onboarding_step, 4)}?org=${only.slug}`
        : `/${only.slug}/dashboard`,
    );
  }

  const t = await getTranslations();
  return (
    <main id="main" className="mx-auto flex max-w-lg flex-col gap-6 px-4 py-16">
      <h1 className="text-xl font-semibold">{t('home.chooseOrg')}</h1>
      <Card className="divide-y divide-border">
        {orgs.map((o) => {
          const href =
            o.status === 'onboarding'
              ? `/onboarding/${Math.min(o.onboarding_step, 4)}?org=${o.slug}`
              : `/${o.slug}/dashboard`;
          return (
            <Link key={o.id} href={href} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-sunken">
              <Building2 aria-hidden size={18} className="text-muted" />
              <span className="flex flex-1 flex-col">
                <span className="font-medium">{o.display_name}</span>
                <span className="text-sm text-muted">
                  {o.status === 'onboarding' ? t('home.continueOnboarding') : `/${o.slug}`}
                </span>
              </span>
              <ChevronRight aria-hidden size={16} className="text-subtle" />
            </Link>
          );
        })}
      </Card>
      <Link href="/onboarding/1" className={buttonClass('secondary', 'md', 'self-start')}>
        <Plus aria-hidden size={16} />
        {t('home.newOrg')}
      </Link>
    </main>
  );
}

/** PIN-ийн данс байгууллага үүсгэж чадахгүй; эрх нь хаагдсан бол энд ирнэ. */
async function StaffNoAccess() {
  const t = await getTranslations();
  return (
    <main id="main" className="mx-auto flex max-w-md flex-col gap-4 px-4 py-16">
      <h1 className="text-xl font-semibold">{t('home.staffNoAccess')}</h1>
      <p className="text-base text-muted">{t('home.staffNoAccessLead')}</p>
      <form action={logoutAction}>
        <button type="submit" className={buttonClass('secondary', 'md')}>
          {t('auth.logout')}
        </button>
      </form>
    </main>
  );
}
