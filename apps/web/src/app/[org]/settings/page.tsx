import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getSessionContext } from '@/features/organizations/server';
import { type SalesSettings, SalesSettingsForm } from '@/features/settings';
import { createClient } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings');
  return { title: t('title') };
}

/** Хувь: DB 0.10 → «10» (мөр, float-оор тооцохгүй). */
function pct(v: unknown, fallback: string): string {
  if (v == null) return fallback;
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(v));
  if (!m) return fallback;
  const hundredths = Number(m[1]) * 10000 + Number((m[2] ?? '').padEnd(4, '0').slice(0, 4));
  const whole = Math.trunc(hundredths / 100);
  const frac = String(hundredths % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
}

/** Байгууллагын тохиргоо: татвар, борлуулалт. Зөвхөн settings.manage. */
export default async function SettingsPage({ params }: PageProps<'/[org]/settings'>) {
  const { org: slug } = await params;
  const ctx = await getSessionContext(slug);
  if (!ctx?.permissions.includes('settings.manage')) notFound();
  const supabase = await createClient();
  const [t, { data }] = await Promise.all([
    getTranslations('settings'),
    supabase
      .from('organizations')
      .select('is_vat_payer,is_city_tax_payer,settings')
      .eq('id', ctx.organization.id)
      .single(),
  ]);
  const s = (data?.settings ?? {}) as Record<string, unknown>;
  const initial: SalesSettings = {
    is_vat_payer: Boolean(data?.is_vat_payer),
    is_city_tax_payer: Boolean(data?.is_city_tax_payer),
    vat_rate: pct(s.vat_rate, '10'),
    city_tax_rate: pct(s.city_tax_rate, '0'),
    negative_stock: s.negative_stock === 'block' ? 'block' : 'allow_flag',
    api_rate_per_minute: String(s.api_rate_per_minute ?? 600),
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <p className="text-base text-muted">{t('lead')}</p>
      </div>
      <SalesSettingsForm orgId={ctx.organization.id} initial={initial} />
    </div>
  );
}
