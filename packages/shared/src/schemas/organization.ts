import { z } from 'zod';
import { isValidSlug } from '../slug';

/**
 * Байгууллагын бүртгэлийн 4 алхам (05-ux-spec §2) ба jsonb талбарууд (03-database-schema §6).
 * Алдааны мессеж нь i18n түлхүүр («errors.*»), текст биш.
 */
const trimmed = (min: number, max: number) =>
  z.string().trim().min(min, 'errors.too_short').max(max, 'errors.too_long');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'errors.too_long')
    .optional()
    .transform((v) => (v ? v : undefined));

export const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
export const PHONE_RE = /^\+976[0-9]{8}$/;

export const INDUSTRIES = ['grocery', 'apparel', 'beauty', 'pharmacy', 'electronics', 'services', 'retail'] as const;

export const step1Basics = z.object({
  displayName: trimmed(2, 60),
  slug: z.string().trim().toLowerCase().refine(isValidSlug, 'errors.slug_invalid'),
  industry: z.enum(INDUSTRIES),
  description: optionalText(500),
  foundedYear: z.coerce
    .number()
    .int()
    .min(1900, 'errors.year_range')
    .max(new Date().getFullYear(), 'errors.year_range')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export const step2Legal = z
  .object({
    skip: z.coerce.boolean().default(false),
    legalName: optionalText(200),
    registryNo: z
      .string()
      .trim()
      .regex(/^([0-9]{7}|[0-9]{11,12})$/, 'errors.registry_no')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    isVatPayer: z.coerce.boolean().default(false),
    isCityTaxPayer: z.coerce.boolean().default(false),
  })
  .refine((v) => v.skip || (v.legalName && v.legalName.length >= 2), {
    path: ['legalName'],
    message: 'errors.required',
  });

export const addressSchema = z.object({
  province: optionalText(60),
  district: optionalText(60),
  khoroo: optionalText(30),
  line: optionalText(200),
  lat: z.coerce
    .number()
    .min(41.5)
    .max(52.2)
    .optional()
    .or(z.literal('').transform(() => undefined)),
  lng: z.coerce
    .number()
    .min(87.7)
    .max(119.95)
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export const contactsSchema = z.object({
  email: z
    .email('errors.email')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, ''))
    .transform((v) => (v && /^[0-9]{8}$/.test(v) ? `+976${v}` : v))
    .refine((v) => v === '' || PHONE_RE.test(v), 'errors.phone')
    .transform((v) => (v ? v : undefined))
    .optional(),
  website: z
    .url('errors.url')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  contactPersonName: optionalText(120),
});

export const step3Contacts = contactsSchema.extend({ address: addressSchema });

export const brandingSchema = z.object({
  primary: z.string().regex(HEX_RE, 'errors.color'),
  secondary: z
    .string()
    .regex(HEX_RE, 'errors.color')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  logoLight: z.string().max(300).optional(),
  logoDark: z.string().max(300).optional(),
  receiptFooter: optionalText(120),
});

export const step4Brand = brandingSchema;

export type Step1Basics = z.infer<typeof step1Basics>;
export type Step2Legal = z.infer<typeof step2Legal>;
export type Step3Contacts = z.infer<typeof step3Contacts>;
export type Step4Brand = z.infer<typeof step4Brand>;

/** zod алдааг маягтын талбар → i18n түлхүүрүүд болгох. */
export function fieldErrorsOf(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    out[key] ??= [];
    out[key].push(issue.message);
  }
  return out;
}
