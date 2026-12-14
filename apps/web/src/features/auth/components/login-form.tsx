'use client';
import { KeyRound } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useActionState, useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  type AuthState,
  forgotPasswordAction,
  sendCodeAction,
  signInWithGoogleAction,
  signInWithPasswordAction,
  signUpAction,
  verifyCodeAction,
} from '../server/actions';

type Mode = 'signin' | 'signup' | 'forgot' | 'otp';

const errOf = (state: AuthState, field: string) => (state && !state.ok ? state.fieldErrors?.[field]?.[0] : undefined);

/** Google-ийн «G» тэмдэг. Google-ийн брэндийн дүрмээр өнгийг өөрчлөхгүй (семантик токен биш). */
function GoogleMark() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 48 48">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

/**
 * Удирдлага, админ: Google эсвэл имэйл + нууц үг. Ажилтан (худалдагч) PIN-ийн хуудсаар.
 * Имэйлийн код нь зөвхөн otpEnabled үед (өөрийн SMTP-тэй).
 */
export function LoginForm({
  next,
  otpEnabled,
  error,
}: {
  next: string | undefined;
  otpEnabled: boolean;
  error: string | undefined;
}) {
  const t = useTranslations();
  const [mode, setMode] = useState<Mode>('signin');
  const [signIn, signInAction, signingIn] = useActionState<AuthState, FormData>(signInWithPasswordAction, null);
  const [signUp, signUpFormAction, signingUp] = useActionState<AuthState, FormData>(signUpAction, null);
  const [forgot, forgotAction, sendingReset] = useActionState<AuthState, FormData>(forgotPasswordAction, null);
  const nextInput = next ? <input type="hidden" name="next" value={next} /> : null;

  const switchTo = (m: Mode) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      className="text-sm font-medium text-primary underline-offset-4 hover:underline"
    >
      {t(`auth.switch.${m}`)}
    </button>
  );

  if (mode === 'otp') {
    return (
      <div className="flex flex-col gap-4">
        <OtpForm next={next} />
        {switchTo('signin')}
      </div>
    );
  }

  if (mode === 'forgot') {
    const sent = forgot?.ok ? forgot.data.email : null;
    const err = errOf(forgot, 'email') ?? (forgot && !forgot.ok && !forgot.fieldErrors ? forgot.code : undefined);
    return (
      <div className="flex flex-col gap-4">
        {sent ? (
          <p className="text-base text-muted" aria-live="polite">
            {t('auth.resetSent', { email: sent })}
          </p>
        ) : (
          <form action={forgotAction} className="flex flex-col gap-4" noValidate>
            <p className="text-base text-muted">{t('auth.forgotLead')}</p>
            <FormField id="reset-email" label={t('auth.email')} error={err ? t(err) : undefined}>
              <Input
                id="reset-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                autoFocus
                aria-invalid={!!err}
                aria-describedby={describedBy('reset-email', err)}
              />
            </FormField>
            <Button type="submit" disabled={sendingReset}>
              {t('auth.sendReset')}
            </Button>
          </form>
        )}
        {switchTo('signin')}
      </div>
    );
  }

  const isSignUp = mode === 'signup';
  const state = isSignUp ? signUp : signIn;
  const emailErr = errOf(state, 'email');
  const passwordErr = errOf(state, 'password');
  const formErr = state && !state.ok && !state.fieldErrors ? state.code : undefined;
  const confirmSent = isSignUp && signUp?.ok ? signUp.data.email : null;

  return (
    <div className="flex flex-col gap-5">
      <form action={signInWithGoogleAction}>
        {nextInput}
        <Button type="submit" variant="secondary" className="w-full">
          <GoogleMark />
          {t('auth.google')}
        </Button>
      </form>
      {error ? (
        <p className="text-sm text-danger" role="alert">
          {t(error === 'oauth' ? 'auth.callbackError.oauth' : 'auth.callbackError.link')}
        </p>
      ) : null}

      <div className="flex items-center gap-3 text-sm text-subtle">
        <span className="h-px flex-1 bg-border" />
        {t('auth.or')}
        <span className="h-px flex-1 bg-border" />
      </div>

      {confirmSent ? (
        <p className="text-base text-muted" aria-live="polite">
          {t('auth.confirmSent', { email: confirmSent })}
        </p>
      ) : (
        <form key={mode} action={isSignUp ? signUpFormAction : signInAction} className="flex flex-col gap-4" noValidate>
          {nextInput}
          <FormField id="email" label={t('auth.email')} error={emailErr ? t(emailErr) : undefined}>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              aria-invalid={!!emailErr}
              aria-describedby={describedBy('email', emailErr)}
            />
          </FormField>
          <FormField
            id="password"
            label={t('auth.password')}
            hint={isSignUp ? t('auth.passwordHint') : undefined}
            error={passwordErr ? t(passwordErr) : undefined}
          >
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              required
              minLength={isSignUp ? 8 : undefined}
              maxLength={72}
              aria-invalid={!!passwordErr}
              aria-describedby={describedBy('password', passwordErr)}
            />
          </FormField>
          {formErr ? (
            <p className="text-sm text-danger" role="alert">
              {t(formErr)}
            </p>
          ) : null}
          <Button type="submit" disabled={isSignUp ? signingUp : signingIn}>
            {isSignUp ? t('auth.signUp') : t('auth.signIn')}
          </Button>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {isSignUp ? switchTo('signin') : switchTo('signup')}
        {isSignUp ? null : switchTo('forgot')}
      </div>
      {otpEnabled ? <div>{switchTo('otp')}</div> : null}

      <Link
        href="/login/pin"
        className="flex items-center gap-2 rounded-sm border border-border px-3 py-2.5 text-sm text-muted hover:bg-surface-sunken hover:text-text"
      >
        <KeyRound aria-hidden size={16} />
        {t('auth.staffLink')}
      </Link>
    </div>
  );
}

/** Нөөц: имэйлийн 6 оронтой код (өөрийн SMTP-тэй үед). */
function OtpForm({ next }: { next: string | undefined }) {
  const t = useTranslations();
  const [sent, sendAction, sending] = useActionState<AuthState, FormData>(sendCodeAction, null);
  const [verified, verifyAction, verifying] = useActionState<AuthState, FormData>(verifyCodeAction, null);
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
        <FormField id="otp-email" label={t('auth.email')} error={err ? t(err) : undefined}>
          <Input
            id="otp-email"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            autoFocus
            aria-invalid={!!err}
            aria-describedby={describedBy('otp-email', err)}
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
