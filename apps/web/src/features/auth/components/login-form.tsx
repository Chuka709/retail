'use client';
import { useTranslations } from 'next-intl';
import { useActionState, useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { type LoginState, sendCodeAction, verifyCodeAction } from '../server/actions';

export function LoginForm({ next }: { next: string | undefined }) {
  const t = useTranslations();
  const [sent, sendAction, sending] = useActionState<LoginState, FormData>(sendCodeAction, null);
  const [verified, verifyAction, verifying] = useActionState<LoginState, FormData>(verifyCodeAction, null);
  const [editing, setEditing] = useState(false);

  const email = sent?.ok && !editing ? sent.data.email : null;

  if (!email) {
    const err = sent && !sent.ok ? (sent.fieldErrors?.email?.[0] ?? sent.code) : undefined;
    return (
      <form
        action={(fd) => {
          setEditing(false);
          sendAction(fd);
        }}
        className="flex flex-col gap-4"
        noValidate
      >
        <FormField id="email" label={t('auth.email')} error={err ? t(err) : undefined}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            autoFocus
            aria-invalid={!!err}
            aria-describedby={describedBy('email', err)}
          />
        </FormField>
        <Button type="submit" disabled={sending}>
          {t('auth.sendCode')}
        </Button>
      </form>
    );
  }

  const err = verified && !verified.ok ? (verified.fieldErrors?.code?.[0] ?? verified.code) : undefined;
  return (
    <form action={verifyAction} className="flex flex-col gap-4" noValidate>
      <p className="text-base text-muted" aria-live="polite">
        {t('auth.codeSent', { email })}
      </p>
      <input type="hidden" name="email" value={email} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <FormField id="code" label={t('auth.code')} hint={t('auth.codeHint')} error={err ? t(err) : undefined}>
        <Input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          autoFocus
          className="num tracking-widest"
          aria-invalid={!!err}
          aria-describedby={describedBy('code', err)}
        />
      </FormField>
      <Button type="submit" disabled={verifying}>
        {t('auth.verify')}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
        {t('auth.changeEmail')}
      </Button>
    </form>
  );
}
