'use client';
import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/browser';

export type SalesSettings = {
  is_vat_payer: boolean;
  is_city_tax_payer: boolean;
  vat_rate: string;
  city_tax_rate: string;
  negative_stock: 'allow_flag' | 'block';
  api_rate_per_minute: string;
};

/** Хувийг «10» гэж бичиж, DB-д 0.10 болгоно (мөнгө биш, хувь — бутархай мөрөөр). */
const PCT = /^\d{1,2}(\.\d{1,2})?$/;
const toFraction = (pct: string) => {
  const [w = '0', f = ''] = pct.split('.');
  const hundredths = Number(w) * 100 + Number(f.padEnd(2, '0'));
  return (hundredths / 10000).toFixed(4);
};

/** Татвар, борлуулалтын тохиргоо (update_org_sales_settings, settings.manage). */
export function SalesSettingsForm({ orgId, initial }: { orgId: string; initial: SalesSettings }) {
  const t = useTranslations('settings.sales');
  const te = useTranslations('errors');
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<SalesSettings>) => {
    setSaved(false);
    setV((x) => ({ ...x, ...patch }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!PCT.test(v.vat_rate) || !PCT.test(v.city_tax_rate)) return setError(te('settings.bad_tax_rate'));
    if (!/^\d{1,5}$/.test(v.api_rate_per_minute)) return setError(te('settings.bad_value'));
    setBusy(true);
    const { error: err } = await createClient().rpc('update_org_sales_settings', {
      p_org: orgId,
      p: {
        is_vat_payer: v.is_vat_payer,
        is_city_tax_payer: v.is_city_tax_payer,
        vat_rate: toFraction(v.vat_rate),
        city_tax_rate: toFraction(v.city_tax_rate),
        negative_stock: v.negative_stock,
        api_rate_per_minute: Number.parseInt(v.api_rate_per_minute, 10),
      },
    });
    setBusy(false);
    if (err) return setError(te(errorKey(err)));
    setSaved(true);
    router.refresh();
  }

  return (
    <Card className="flex flex-col gap-5 p-6">
      <form onSubmit={submit} className="flex flex-col gap-5">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-base font-semibold">{t('taxTitle')}</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={v.is_vat_payer}
              onChange={(e) => set({ is_vat_payer: e.target.checked })}
              disabled={busy}
            />
            {t('isVatPayer')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={v.is_city_tax_payer}
              onChange={(e) => set({ is_city_tax_payer: e.target.checked })}
              disabled={busy}
            />
            {t('isCityTaxPayer')}
          </label>
          <FormField id="vat-rate" label={t('vatRate')} hint={t('vatRateHint')}>
            <Input
              id="vat-rate"
              inputMode="decimal"
              className="num"
              value={v.vat_rate}
              onChange={(e) => set({ vat_rate: e.target.value.replace(',', '.') })}
              disabled={busy || !v.is_vat_payer}
            />
          </FormField>
          <FormField id="ctax-rate" label={t('cityTaxRate')} hint={t('cityTaxRateHint')}>
            <Input
              id="ctax-rate"
              inputMode="decimal"
              className="num"
              value={v.city_tax_rate}
              onChange={(e) => set({ city_tax_rate: e.target.value.replace(',', '.') })}
              disabled={busy || !v.is_city_tax_payer}
            />
          </FormField>
        </fieldset>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-base font-semibold">{t('salesTitle')}</legend>
          <FormField id="neg-stock" label={t('negativeStock')}>
            <Select
              id="neg-stock"
              value={v.negative_stock}
              onChange={(e) => set({ negative_stock: e.target.value as SalesSettings['negative_stock'] })}
              disabled={busy}
            >
              <option value="allow_flag">{t('negativeAllow')}</option>
              <option value="block">{t('negativeBlock')}</option>
            </Select>
          </FormField>
          <FormField id="api-rate" label={t('apiRate')} hint={t('apiRateHint')}>
            <Input
              id="api-rate"
              inputMode="numeric"
              className="num"
              value={v.api_rate_per_minute}
              onChange={(e) => set({ api_rate_per_minute: e.target.value })}
              disabled={busy}
            />
          </FormField>
        </fieldset>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>
            {busy ? <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" /> : null}
            {t('save')}
          </Button>
          {saved ? (
            <p className="flex items-center gap-1.5 text-sm text-success" role="status">
              <CircleCheck aria-hidden size={14} />
              {t('saved')}
            </p>
          ) : null}
          {error ? (
            <p className="flex items-center gap-1.5 text-sm text-danger" role="alert">
              <CircleAlert aria-hidden size={14} />
              {error}
            </p>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
