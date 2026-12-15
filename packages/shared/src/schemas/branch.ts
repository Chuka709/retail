import { z } from 'zod';

/**
 * 1.3 Салбар ба эрх: бүс, салбар, касс, үүрэг, үүрэг оноолт.
 * DB-ийн check-тэй ижил дүрэм (03-database-schema §4). Алдааны мессеж нь i18n түлхүүр.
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
const optionalUuid = z
  .union([z.uuid(), z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined));

/** Монголын хүрээ (DB: branches.lat/lng check). */
export const MN_BOUNDS = { minLat: 41.5, maxLat: 52.2, minLng: 87.7, maxLng: 119.95 } as const;

export function inMongolia(lat: number, lng: number): boolean {
  return lat >= MN_BOUNDS.minLat && lat <= MN_BOUNDS.maxLat && lng >= MN_BOUNDS.minLng && lng <= MN_BOUNDS.maxLng;
}

const coord = (min: number, max: number) =>
  z
    .union([z.literal(''), z.coerce.number().min(min, 'errors.coord_range').max(max, 'errors.coord_range')])
    .optional()
    .transform((v) => (v === '' || v === undefined ? undefined : Math.round(v * 1e6) / 1e6));

export const BRANCH_KINDS = ['store', 'warehouse', 'service_point'] as const;
export const BRANCH_STATUSES = ['active', 'temporarily_closed'] as const;

export const branchSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,6}$/, 'errors.branch_code'),
    name: trimmed(2, 80),
    kind: z.enum(BRANCH_KINDS).default('store'),
    status: z.enum(BRANCH_STATUSES).default('active'),
    regionId: optionalUuid,
    province: optionalText(60),
    district: optionalText(60),
    khoroo: optionalText(30),
    addressLine: optionalText(200),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9]{8}$/, 'errors.phone')
      .transform((v) => `+976${v}`)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    lat: coord(MN_BOUNDS.minLat, MN_BOUNDS.maxLat),
    lng: coord(MN_BOUNDS.minLng, MN_BOUNDS.maxLng),
  })
  .refine((v) => (v.lat === undefined) === (v.lng === undefined), {
    path: ['lat'],
    message: 'errors.coord_pair',
  });
export type BranchInput = z.infer<typeof branchSchema>;

export const regionSchema = z.object({
  name: trimmed(2, 60),
  code: optionalText(10),
});

export const deviceSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,4}$/, 'errors.device_code'),
  name: trimmed(2, 60),
  ebarimtPosNo: optionalText(40),
});

export const roleSchema = z.object({
  name: trimmed(2, 40),
  permissions: z
    .array(z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/))
    .min(1, 'errors.roles.empty')
    .max(100),
});

export const SCOPES = ['org', 'region', 'branch'] as const;

/** «2026-12-31» → тэр өдрийн төгсгөл, Улаанбаатарын цагаар (UTC+8, зуны цаггүй). */
export function endOfDayUlaanbaatar(date: string): string {
  return `${date}T23:59:59+08:00`;
}

export const assignmentSchema = z
  .object({
    membershipId: z.uuid(),
    roleId: z.uuid('errors.required'),
    scope: z.enum(SCOPES),
    regionId: optionalUuid,
    branchId: optionalUuid,
    until: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'errors.date')
      .optional()
      .or(z.literal('').transform(() => undefined)),
  })
  .refine((v) => v.scope !== 'region' || v.regionId, { path: ['regionId'], message: 'errors.required' })
  .refine((v) => v.scope !== 'branch' || v.branchId, { path: ['branchId'], message: 'errors.required' })
  .transform((v) => ({
    membershipId: v.membershipId,
    roleId: v.roleId,
    regionId: v.scope === 'region' ? v.regionId : undefined,
    branchId: v.scope === 'branch' ? v.branchId : undefined,
    validUntil: v.until ? endOfDayUlaanbaatar(v.until) : undefined,
  }));

const num = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
const PATTERNS = [
  new RegExp(`!3d${num}!4d${num}`), // Google Maps-ийн газрын тэмдэглэгээ (хамгийн нарийн)
  new RegExp(`@${num},${num}`), // .../@47.918,106.917,15z
  new RegExp(String.raw`[?&](?:q|query|ll|center|destination)=${num},(?:\+|%20|\s)*${num}`),
  new RegExp(String.raw`^\s*${num}\s*[,;\s]\s*${num}\s*$`), // «47.918, 106.917»
];

/**
 * Google Maps (эсвэл OSM)-ийн холбоос, «lat, lng» текстээс координат задлах. Монголоос гадуур бол null.
 * Богино холбоос (maps.app.goo.gl) координатгүй тул null — хэрэглэгч газрын зураг дээр дарна.
 */
export function parseMapLink(input: string): { lat: number; lng: number } | null {
  if (!input || input.length > 2000) return null;
  let text = input.trim().replace(/\+/g, ' ');
  try {
    text = decodeURIComponent(text);
  } catch {
    // Эвдэрсэн %-кодчилол: байгаагаар нь уншина.
  }
  for (const re of PATTERNS) {
    const m = re.exec(text);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && inMongolia(lat, lng)) {
      return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
    }
  }
  return null;
}

/** Дараагийн чөлөөт код: S01, S02… / K1, K2… */
export function nextCode(prefix: string, existing: readonly string[], pad: number): string {
  const used = new Set(existing.map((c) => c.toUpperCase()));
  for (let i = 1; i < 10 ** pad; i++) {
    const code = `${prefix}${String(i).padStart(pad, '0')}`;
    if (!used.has(code)) return code;
  }
  return '';
}
