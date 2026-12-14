'use server';
import 'server-only';
import { fail, ok, type Result } from '@retail/shared/result';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { safeNext } from '@/lib/auth/safe-next';
import { createClient } from '@/lib/supabase/server';

const emailSchema = z.object({ email: z.email('errors.email') });
const verifySchema = z.object({
  email: z.email('errors.email'),
  code: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/, 'errors.otp_invalid'),
  next: z.string().optional(),
});

export type LoginState = Result<{ email: string }> | null;

export async function sendCodeAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = emailSchema.safeParse({ email: form.get('email') });
  if (!parsed.success) return fail('validation', { email: ['errors.email'] });
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: true },
  });
  if (error) return fail(error.status === 429 ? 'errors.otp_rate_limited' : 'errors.generic');
  return ok({ email: parsed.data.email });
}

export async function verifyCodeAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = verifySchema.safeParse({
    email: form.get('email'),
    code: form.get('code'),
    next: form.get('next') ?? undefined,
  });
  if (!parsed.success) return fail('validation', { code: ['errors.otp_invalid'] });
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    email: parsed.data.email,
    token: parsed.data.code,
    type: 'email',
  });
  if (error) {
    return error.status === 429
      ? fail('errors.otp_rate_limited')
      : fail('validation', { code: ['errors.otp_invalid'] });
  }
  redirect(safeNext(parsed.data.next));
}

export async function logoutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}
