'use client';
import { useTranslations } from 'next-intl';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { saveLegalAction } from '../server/actions';
import { FormError, StepActions } from './step-actions';
import { useStepForm } from './use-step-form';

export type LegalInitial = {
  id: string;
  slug: string;
  legal_name: string;
  registry_no: string | null;
  is_vat_payer: boolean;
  is_city_tax_payer: boolean;
};

export function LegalForm({ org }: { org: LegalInitial }) {
  const t = useTranslations('onboarding');
  const { formAction, fieldError, value, formCode, formKey } = useStepForm(saveLegalAction);
  const nameErr = fieldError('legalName');
  const regErr = fieldError('registryNo');
  const checked = (name: string, initial: boolean) => (value(name) ? value(name) === 'on' : initial);

  return (
    <form key={formKey} action={formAction} className="flex flex-col gap-5" noValidate>
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-text">{t('legal.heading')}</h1>
        <p className="text-base text-muted">{t('legal.lead')}</p>
      </header>
      <FormError code={formCode} />
      <input type="hidden" name="orgId" value={org.id} />
      <input type="hidden" name="slug" value={org.slug} />

      <FormField id="legalName" label={t('legal.legalName')} error={nameErr}>
        <Input
          id="legalName"
          name="legalName"
          maxLength={200}
          defaultValue={value('legalName', org.legal_name)}
          autoFocus
          aria-invalid={!!nameErr}
          aria-describedby={describedBy('legalName', nameErr)}
        />
      </FormField>
      <FormField id="registryNo" label={t('legal.registryNo')} hint={t('legal.registryHint')} error={regErr}>
        <Input
          id="registryNo"
          name="registryNo"
          inputMode="numeric"
          maxLength={12}
          className="num max-w-56"
          defaultValue={value('registryNo', org.registry_no)}
          aria-invalid={!!regErr}
          aria-describedby={describedBy('registryNo', regErr)}
        />
      </FormField>
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">{t('steps.2')}</legend>
        {(
          [
            ['isVatPayer', 'vat', org.is_vat_payer],
            ['isCityTaxPayer', 'cityTax', org.is_city_tax_payer],
          ] as const
        ).map(([name, label, initial]) => (
          <label key={name} className="flex min-h-11 items-center gap-3 text-base text-text">
            <input
              type="checkbox"
              name={name}
              defaultChecked={checked(name, initial)}
              className="size-5 accent-primary"
            />
            {t(`legal.${label}`)}
          </label>
        ))}
      </fieldset>

      <div className="flex flex-col gap-3">
        <StepActions backHref={`/onboarding/1?org=${encodeURIComponent(org.slug)}`} />
        <Button type="submit" name="skip" value="true" variant="ghost" size="sm" formNoValidate className="self-end">
          {t('fillLater')}
        </Button>
      </div>
    </form>
  );
}
