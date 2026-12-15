'use server';
import 'server-only';
import { fail, type Result } from '@retail/shared/result';
import { extractOrgSlug, pinLogin } from '@retail/shared/schemas/auth';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createAdminClient, hmacHex } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { PIN_ORG_COOKIE } from './pin-org';

export type PinState = (Result<null> & { values?: { org: string; username: string } }) | null;

type VerifyResult =
  | { ok: true; membership_id: string; user_id: string | null; organization_id: string; display_name: string | null }
  | { ok: false; reason: 'invalid' | 'locked' | 'rate_limited'; until?: string };

/** Ажилтны auth данс: имэйл хүргэгдэхгүй (.invalid домэйн), нууц үггүй. Зөвхөн PIN-ээр нэвтэрнэ. */
const staffEmail = (membershipId: string) => `${membershipId}@staff.invalid`;

async function clientIp(): Promise<string> {
  const h = await headers();
  // Vercel x-forwarded-for-ийг өөрөө тавьдаг (клиентийн утгыг дарж бичнэ).
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown';
}

/**
 * Ажилтан: байгууллагын URL нэр + нэвтрэх нэр + PIN.
 * 1) verify_staff_pin (service_role, түгжээ + IP хязгаар DB-д) → 2) анх бол auth данс үүсгэж холбоно
 * → 3) generateLink (имэйл илгээхгүй, зөвхөн токен) → 4) verifyOtp-оор энэ хөтөчид сешн cookie.
 * Supabase руу 3 хүсэлт (анх удаа 5). Realtime, давтан дуудлага байхгүй.
 */
export async function pinLoginAction(_prev: PinState, form: FormData): Promise<PinState> {
  const raw = {
    org: form.get('org')?.toString() ?? '',
    username: form.get('username')?.toString() ?? '',
  };
  // Бүтэн хаяг хуулсан бол маягтад URL нэрийг нь буцааж харуулна.
  const values = { org: extractOrgSlug(raw.org), username: raw.username };
  const parsed = pinLogin.safeParse({ ...raw, pin: form.get('pin')?.toString() ?? '' });
  if (!parsed.success) {
    return { ...fail('validation', z.flattenError(parsed.error).fieldErrors as Record<string, string[]>), values };
  }
  const { org, username, pin } = parsed.data;

  const admin = createAdminClient();
  const ipHash = await hmacHex(`${org}|${await clientIp()}`);
  if (!admin || !ipHash) return { ...fail('errors.pin.unavailable'), values };

  const { data, error } = await admin.rpc('verify_staff_pin', {
    p_org_slug: org,
    p_username: username,
    p_pin: pin,
    p_ip_hash: ipHash,
  });
  if (error || !data) return { ...fail('errors.generic'), values };
  const res = data as VerifyResult;
  if (!res.ok) {
    const code =
      res.reason === 'locked'
        ? 'errors.pin.locked'
        : res.reason === 'rate_limited'
          ? 'errors.pin.rate_limited'
          : 'errors.pin.invalid';
    return { ...fail(code), values };
  }

  const email = staffEmail(res.membership_id);
  if (!res.user_id) {
    const created = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: { staff: true },
      user_metadata: { full_name: res.display_name },
    });
    // email_exists: өмнөх оролдлого данс үүсгээд холбож амжаагүй — доорх generateLink-ээр id-г авна.
    if (created.error && created.error.code !== 'email_exists') return { ...fail('errors.generic'), values };
  }

  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const tokenHash = link.data?.properties?.hashed_token;
  const userId = link.data?.user?.id;
  if (link.error || !tokenHash || !userId) return { ...fail('errors.generic'), values };
  if (!res.user_id) {
    const attached = await admin.rpc('attach_staff_user', { p_membership: res.membership_id, p_user: userId });
    if (attached.error) return { ...fail('errors.generic'), values };
  } else if (res.user_id !== userId) {
    return { ...fail('errors.generic'), values };
  }

  const supabase = await createClient();
  const { error: sessionError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
  if (sessionError) return { ...fail('errors.generic'), values };

  (await cookies()).set(PIN_ORG_COOKIE, org, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  });
  redirect(`/${org}/dashboard`);
}
