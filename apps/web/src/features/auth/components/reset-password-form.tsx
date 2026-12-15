'use client';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type AuthState, updatePasswordAction } from '../server/actions';

export function ResetPasswordForm() {
  const t = useTranslations();
  const [state, action, pending] = useActionState<AuthState, FormData>(updatePasswordAction, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  const pwErr = fe?.password?.[0];
  const confirmErr = fe?.confirm?.[0];
  const formErr = state && !state.ok && !fe ? state.code : undefined;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormField id="password" label={t('auth.newPassword')} hint={t('auth.passwordHint')} error={pwErr && t(pwErr)}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={72}
          required
          autoFocus
          aria-invalid={!!pwErr}
          aria-describedby={describedBy('password', pwErr)}
        />
      </FormField>
      <FormField id="confirm" label={t('auth.confirmPassword')} error={confirmErr && t(confirmErr)}>
        <Input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          maxLength={72}
          required
          aria-invalid={!!confirmErr}
          aria-describedby={describedBy('confirm', confirmErr)}
        />
      </FormField>
      {formErr ? (
        <p className="text-sm text-danger" role="alert">
          {t(formErr)}
        </p>
      ) : null}
      <Button type="submit" disabled={pending}>
        {t('auth.savePassword')}
      </Button>
    </form>
  );
}
