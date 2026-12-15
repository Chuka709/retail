'use server';
import 'server-only';
import { fail, ok, type Result } from '@retail/shared/result';
import { emailOnly, newPassword, passwordSignIn, passwordSignUp } from '@retail/shared/schemas/auth';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { safeNext } from '@/lib/auth/safe-next';
import { env } from '@/lib/env';
import { createClient, getUser } from '@/lib/supabase/server';

/**
 * Удирдлага, админы нэвтрэлт: Google (OAuth, PKCE) эсвэл имэйл + нууц үг.
 * Supabase-ийн анхдагч SMTP цагт 2 имэйл, зөвхөн төслийн багийн хаяг руу илгээдэг тул
 * бүртгүүлэх, нэвтрэх нь имэйл шаардахгүй («Confirm email» унтраалттай үед).
 * Имэйлийн 6 оронтой код (OTP) нь нөөц: AUTH_EMAIL_OTP=on ба өөрийн SMTP тохируулсан үед л харагдана.
 */
export type AuthState = Result<{ email: string; sent?: boolean }> | null;

type AuthError = { status?: number | undefined; code?: string | undefined } | null;

function authFail(error: AuthError): Result<never> {
  if (error?.status === 429 || error?.code?.startsWith('over_')) return fail('errors.rate_limited');
  switch (error?.code) {
    case 'invalid_credentials':
      return fail('errors.bad_credentials');
    case 'email_not_confirmed':
      return fail('errors.email_not_confirmed');
    case 'user_already_exists':
    case 'email_exists':
      return fail('errors.email_taken');
    case 'weak_password':
      return fail('validation', { password: ['errors.password_short'] });
    case 'email_address_not_authorized':
      return fail('errors.email_not_authorized');
    case 'signup_disabled':
      return fail('errors.signup_disabled');
    default:
      return fail('errors.generic');
  }
}

const fieldErrors = (error: z.ZodError) => z.flattenError(error).fieldErrors as Record<string, string[]>;
const nextOf = (form: FormData) => safeNext(form.get('next')?.toString());

export async function signInWithPasswordAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = passwordSignIn.safeParse({ email: form.get('email'), password: form.get('password') });
  if (!parsed.success) return fail('validation', fieldErrors(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return authFail(error);
  redirect(nextOf(form));
}

export async function signUpAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = passwordSignUp.safeParse({ email: form.get('email'), password: form.get('password') });
  if (!parsed.success) return fail('validation', fieldErrors(parsed.error));
  const next = nextOf(form);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${env.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=${encodeURIComponent(next)}` },
  });
  if (error) return authFail(error);
  // «Confirm email» унтраалттай бол сешн шууд үүснэ. Асаалттай бол баталгаажуулах имэйл явсан.
  if (data.session) redirect(next);
  return ok({ email: parsed.data.email, sent: true });
}

/** Google руу чиглүүлнэ; буцаж /auth/callback-д ирнэ (PKCE code verifier cookie-д). */
export async function signInWithGoogleAction(form: FormData): Promise<void> {
  const next = nextOf(form);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${env.NEXT_PUBLIC_SITE_URL}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) redirect('/login?error=oauth');
  redirect(data.url);
}

/** Имэйл бүртгэлтэй эсэхийг задруулахгүй: үргэлж «илгээлээ» гэнэ (хязгаар хэтэрснээс бусад үед). */
export async function forgotPasswordAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = emailOnly.safeParse({ email: form.get('email') });
  if (!parsed.success) return fail('validation', fieldErrors(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${env.NEXT_PUBLIC_SITE_URL}/auth/confirm?next=/auth/reset-password`,
  });
  if (error && (error.status === 429 || error.code?.startsWith('over_'))) return fail('errors.rate_limited');
  return ok({ email: parsed.data.email, sent: true });
}

/** Нууц үг сэргээх холбоосоор (эсвэл нэвтэрсэн үед) шинэ нууц үг. Ажилтан PIN-тэй тул хамаарахгүй. */
export async function updatePasswordAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = newPassword.safeParse({ password: form.get('password'), confirm: form.get('confirm') });
  if (!parsed.success) return fail('validation', fieldErrors(parsed.error));
  const user = await getUser();
  if (!user || user.isStaff) return fail('errors.auth.required');
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return error.code === 'same_password' ? fail('errors.same_password') : authFail(error);
  redirect('/');
}

// ---------------------------------------------------------------------------------------------
// Нөөц: имэйлийн 6 оронтой код. Өөрийн SMTP + Magic Link загварт {{ .Token }} тохируулсан үед.
// ---------------------------------------------------------------------------------------------
const otpEnabled = () => process.env.AUTH_EMAIL_OTP === 'on';
const verifySchema = z.object({
  email: z.email('errors.email'),
  code: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/, 'errors.otp_invalid'),
});

export async function sendCodeAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  if (!otpEnabled()) return fail('errors.generic');
  const parsed = emailOnly.safeParse({ email: form.get('email') });
  if (!parsed.success) return fail('validation', { email: ['errors.email'] });
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: true },
  });
  if (error) return authFail(error);
  return ok({ email: parsed.data.email });
}

export async function verifyCodeAction(_prev: AuthState, form: FormData): Promise<AuthState> {
  if (!otpEnabled()) return fail('errors.generic');
  const parsed = verifySchema.safeParse({ email: form.get('email'), code: form.get('code') });
  if (!parsed.success) return fail('validation', { code: ['errors.otp_invalid'] });
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email: parsed.data.email, token: parsed.data.code, type: 'email' });
  if (error) {
    return error.status === 429
      ? fail('errors.otp_rate_limited')
      : fail('validation', { code: ['errors.otp_invalid'] });
  }
  redirect(nextOf(form));
}

/** Ажилтан гарвал PIN-ийн хуудас руу (байгууллагыг cookie санана), бусад нь /login. */
export async function logoutAction(): Promise<void> {
  const user = await getUser();
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(user?.isStaff ? '/login/pin' : '/login');
}
