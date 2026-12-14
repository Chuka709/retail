'use client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type PinState, pinLoginAction } from '../server/pin-actions';

/** Ажилтан: байгууллагын URL нэр + нэвтрэх нэр + PIN. Имэйл, нууц үг хэрэггүй. */
export function PinLoginForm({ org }: { org: string | undefined }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<PinState, FormData>(pinLoginAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const err = (f: string) => fe?.[f]?.[0];
  const formErr = state && !state.ok && !fe ? state.code : undefined;
  const orgValue = state?.values?.org ?? org ?? '';

  return (
    <div className="flex flex-col gap-5">
      <form action={action} className="flex flex-col gap-4" noValidate>
        <FormField
          id="org"
          label={t('auth.pin.org')}
          hint={t('auth.pin.orgHint')}
          error={err('org') && t(err('org') as string)}
        >
          <Input
            id="org"
            name="org"
            defaultValue={orgValue}
            autoComplete="organization"
            autoCapitalize="none"
            spellCheck={false}
            required
            aria-invalid={!!err('org')}
            aria-describedby={describedBy('org', err('org'))}
          />
        </FormField>
        <FormField id="username" label={t('auth.pin.username')} error={err('username') && t(err('username') as string)}>
          <Input
            id="username"
            name="username"
            defaultValue={state?.values?.username ?? ''}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            autoFocus={!!orgValue}
            aria-invalid={!!err('username')}
            aria-describedby={describedBy('username', err('username'))}
          />
        </FormField>
        <FormField id="pin" label={t('auth.pin.pin')} error={err('pin') && t(err('pin') as string)}>
          <Input
            id="pin"
            name="pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="[0-9]{4,6}"
            maxLength={6}
            required
            className="num tracking-widest"
            aria-invalid={!!err('pin')}
            aria-describedby={describedBy('pin', err('pin'))}
          />
        </FormField>
        {formErr ? (
          <p className="text-sm text-danger" role="alert">
            {t(formErr)}
          </p>
        ) : null}
        <Button type="submit" disabled={pending}>
          {t('auth.signIn')}
        </Button>
      </form>
      <Link
        href="/login"
        className="flex items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        <ArrowLeft aria-hidden size={16} />
        {t('auth.pin.backToLogin')}
      </Link>
    </div>
  );
}
