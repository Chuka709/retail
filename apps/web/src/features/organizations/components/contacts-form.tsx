'use client';
import { useTranslations } from 'next-intl';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Input } from '@/components/ui/input';
import { saveContactsAction } from '../server/actions';
import { FormError, StepActions } from './step-actions';
import { useStepForm } from './use-step-form';

export type ContactsInitial = {
  id: string;
  slug: string;
  contacts: { email?: string; phone?: string; website?: string; contact_person?: { name?: string } };
  address: { province?: string; district?: string; khoroo?: string; line?: string };
};

/** +976XXXXXXXX → XXXXXXXX (маягтад 8 оронтой харуулна). */
function localPhone(v: string | undefined) {
  return v?.startsWith('+976') ? v.slice(4) : (v ?? '');
}

export function ContactsForm({ org }: { org: ContactsInitial }) {
  const t = useTranslations('onboarding');
  const { formAction, fieldError, value, formCode, formKey } = useStepForm(saveContactsAction);

  const field = (
    name: string,
    label: string,
    initial: string | undefined,
    props: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string } = {},
  ) => {
    const { hint, ...inputProps } = props;
    const err = fieldError(name);
    const id = name.replace('.', '-');
    return (
      <FormField id={id} label={label} hint={hint} optionalLabel={t('optional')} error={err}>
        <Input
          id={id}
          name={name}
          defaultValue={value(name, initial)}
          aria-invalid={!!err}
          aria-describedby={describedBy(id, err)}
          {...inputProps}
        />
      </FormField>
    );
  };

  return (
    <form key={formKey} action={formAction} className="flex flex-col gap-5" noValidate>
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-text">{t('contacts.heading')}</h1>
        <p className="text-base text-muted">{t('contacts.lead')}</p>
      </header>
      <FormError code={formCode} />
      <input type="hidden" name="orgId" value={org.id} />
      <input type="hidden" name="slug" value={org.slug} />

      <div className="grid gap-5 sm:grid-cols-2">
        {field('email', t('contacts.email'), org.contacts.email, {
          type: 'email',
          autoComplete: 'email',
          autoFocus: true,
        })}
        {field('phone', t('contacts.phone'), localPhone(org.contacts.phone), {
          type: 'tel',
          inputMode: 'tel',
          autoComplete: 'tel-national',
          hint: t('contacts.phoneHint'),
          className: 'num',
        })}
        {field('website', t('contacts.website'), org.contacts.website, { type: 'url', placeholder: 'https://' })}
        {field('contactPersonName', t('contacts.contactPerson'), org.contacts.contact_person?.name, {
          autoComplete: 'name',
        })}
      </div>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-md font-medium text-text">{t('contacts.address')}</legend>
        <div className="grid gap-5 sm:grid-cols-3">
          {field('address.province', t('contacts.province'), org.address.province, { autoComplete: 'address-level1' })}
          {field('address.district', t('contacts.district'), org.address.district, { autoComplete: 'address-level2' })}
          {field('address.khoroo', t('contacts.khoroo'), org.address.khoroo, { autoComplete: 'address-level3' })}
        </div>
        {field('address.line', t('contacts.line'), org.address.line, { autoComplete: 'street-address' })}
      </fieldset>

      <StepActions backHref={`/onboarding/2?org=${encodeURIComponent(org.slug)}`} />
    </form>
  );
}
