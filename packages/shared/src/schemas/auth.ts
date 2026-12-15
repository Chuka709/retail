import { z } from 'zod';
import { isValidSlug } from '../slug';

/**
 * Нэвтрэлтийн маягтууд. DB-ийн дүрэмтэй (20261214001400_staff_pin_login.sql) ижил.
 * Алдааны мессеж нь i18n түлхүүр («errors.*»).
 */
export const USERNAME_RE = /^[a-z0-9а-яёөү._-]{2,32}$/;

/** Нэвтрэх нэр: зай хасаад жижиг үсэг (кирилл ч). */
export const normalizeUsername = (v: string) => v.trim().toLocaleLowerCase('mn');

/** DB-ийн app.pin_is_weak-тай ижил: 4–6 оронтой тоо, 0000, 1234, 4321 маягийн дараалал хориотой. */
export function isWeakPin(pin: string): boolean {
  if (!/^[0-9]{4,6}$/.test(pin)) return true;
  if (/^(.)\1+$/.test(pin)) return true;
  return '01234567890'.includes(pin) || '09876543210'.includes(pin);
}

const email = z.string().trim().toLowerCase().pipe(z.email('errors.email'));
// bcrypt 72 байтаас урт нууц үгийн үлдсэнийг тасалдаг тул дээд хязгаар.
const password = z.string().min(8, 'errors.password_short').max(72, 'errors.too_long');

export const passwordSignIn = z.object({
  email,
  password: z.string().min(1, 'errors.required').max(72, 'errors.too_long'),
});
export const passwordSignUp = z.object({ email, password });
export const emailOnly = z.object({ email });
export const newPassword = z
  .object({ password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'errors.password_mismatch' });

const username = z
  .string()
  .transform(normalizeUsername)
  .refine((v) => USERNAME_RE.test(v), 'errors.username_invalid');
const pin = z
  .string()
  .trim()
  .regex(/^[0-9]{4,6}$/, 'errors.pin_format');

/**
 * Байгууллагын URL нэрийн талбарт бүтэн хаяг хуулж тавьсан ч URL нэрийг салгаж авна:
 * «https://…/login/pin?org=munkhly» → «munkhly», «https://…/munkhly/dashboard» → «munkhly».
 */
export function extractOrgSlug(input: string): string {
  const v = input.trim();
  const query = v.match(/[?&]org=([^&#\s]+)/i)?.[1];
  if (query) {
    try {
      return decodeURIComponent(query).trim().toLowerCase();
    } catch {
      return query.toLowerCase();
    }
  }
  if (/^https?:\/\//i.test(v)) {
    try {
      const first = new URL(v).pathname.split('/').find(Boolean);
      if (first && first !== 'login') return first.toLowerCase();
    } catch {
      // буруу хаяг: доорх шалгалт алдаа гаргана
    }
  }
  return v.toLowerCase();
}

export const pinLogin = z.object({
  org: z.string().transform(extractOrgSlug).refine(isValidSlug, 'errors.slug_invalid'),
  username,
  pin,
});

export const STAFF_ROLES = ['cashier', 'branch_manager'] as const;

/** Шинэ PIN: хэлбэр + сул эсэх. */
export const newPin = pin.refine((v) => !isWeakPin(v), 'errors.pin_weak');

export const staffCreate = z.object({
  displayName: z.string().trim().min(2, 'errors.too_short').max(60, 'errors.too_long'),
  username,
  pin: newPin,
  role: z.enum(STAFF_ROLES, 'errors.staff.bad_role'),
  branchId: z
    .uuid('errors.staff.bad_branch')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});
