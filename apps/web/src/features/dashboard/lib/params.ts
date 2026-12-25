/**
 * Хянах самбарын шүүлтүүр: URL ↔ RPC. «Өнөөдөр»-ийг DB байгууллагын цагийн бүсээр тооцно (preset),
 * тиймээс сервер, хөтөч хоёрт цагийн бүсийн тооцоо хэрэггүй.
 */
export const PRESETS = ['today', 'yesterday', '7d', '30d', 'mtd', 'prev_month', 'ytd', 'custom'] as const;
export type Preset = (typeof PRESETS)[number];

export type DashParams = { preset: Preset; from: string; to: string; branchId: string };

/** Нээлттэй таб, өнөөдрийг агуулсан мужид автоматаар шинэчлэх давтамж (Realtime-гүй, free plan). */
export const POLL_MS = 60_000;
/** Шинэ борлуулалт байгаа эсэхийг шалгах давтамж (жижиг асуулга, 01 §1: «< 5 сек»). */
export const VERSION_MS = 4_000;
export const MAX_RANGE_DAYS = 366;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(s: string | null | undefined): s is string {
  if (!s || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export function parseDashParams(get: (k: string) => string | null | undefined, branchIds: string[]): DashParams {
  const b = get('branch') ?? '';
  const branchId = branchIds.includes(b) ? b : '';
  const raw = get('range') as Preset | null | undefined;
  const from = get('from');
  const to = get('to');
  if (raw === 'custom' && validDate(from) && validDate(to)) {
    const [f, t] = from <= to ? [from, to] : [to, from];
    const span = daysBetween(f, t);
    if (span <= MAX_RANGE_DAYS) return { preset: 'custom', from: f, to: t, branchId };
  }
  const preset = raw && raw !== 'custom' && PRESETS.includes(raw) ? raw : 'today';
  return { preset, from: '', to: '', branchId };
}

export function dashQuery(s: Partial<DashParams>): string {
  const p = new URLSearchParams();
  if (s.preset && s.preset !== 'today') p.set('range', s.preset);
  if (s.preset === 'custom') {
    if (s.from) p.set('from', s.from);
    if (s.to) p.set('to', s.to);
  }
  if (s.branchId) p.set('branch', s.branchId);
  const str = p.toString();
  return str ? `?${str}` : '';
}

export function rpcArgs(s: DashParams): Record<string, string> {
  const a: Record<string, string> = s.preset === 'custom' ? { from: s.from, to: s.to } : { preset: s.preset };
  if (s.branchId) a.branch_id = s.branchId;
  return a;
}
