import {
  clampChroma,
  converter,
  formatHex,
  modeLrgb,
  modeOklab,
  modeOklch,
  modeRgb,
  parseHex,
  useMode as registerMode,
  wcagContrast,
} from 'culori/fn';

/**
 * Байгууллагын үндсэн өнгөөс light/dark палитр гаргах (04-frontend-structure §5.3).
 * - Хэрэглэгчийн өнгийг аль болох хэвээр үлдээнэ; гадаргуу дээр 4.5:1 хүрэхгүй бол л
 *   OKLCH гэрэлтэлтийг алхам алхмаар өөрчилнө (light-д бараан, dark-д цайвар).
 * - Гаралт бүгд жижиг үсгийн #rrggbb (DB болон <style>-д зөвхөн ийм утга орно).
 * Семантик өнгө (амжилт, алдаа) брэндээс хэзээ ч үүсэхгүй.
 */
// culori/fn нь tree-shake хийгддэг тул хэрэгтэй өнгөний орон зайг гараар бүртгэнэ.
registerMode(modeRgb);
registerMode(modeLrgb);
registerMode(modeOklab);
registerMode(modeOklch);
const toOklch = converter('oklch');

export const SURFACES = {
  light: { bg: '#f6f7f9', surface: '#ffffff' },
  dark: { bg: '#0e1013', surface: '#16191e' },
} as const;

const TEXT_ON_LIGHT = '#ffffff';
const TEXT_ON_DARK = '#14171c';
const MIN_CONTRAST = 4.5;

export type ModePalette = {
  primary: string;
  'primary-hover': string;
  'primary-fg': string;
  soft: string;
  'soft-fg': string;
};

export type Palette = {
  source: string;
  light: ModePalette;
  dark: ModePalette;
  /** Анхны өнгийг уншигдахуйц болгож өөрчилсөн эсэх */
  adjusted: { light: boolean; dark: boolean };
};

type Oklch = { mode: 'oklch'; l: number; c: number; h?: number };

function hex(c: Oklch): string {
  return formatHex(clampChroma(c, 'oklch')) ?? '#000000';
}

function withL(c: Oklch, l: number, chromaScale = 1): Oklch {
  return { mode: 'oklch', l: Math.min(1, Math.max(0, l)), c: c.c * chromaScale, h: c.h ?? 0 };
}

/** Гадаргуу дээр 4.5:1 хүртэл гэрэлтэлтийг өөрчилнө. dir: -1 бараан, +1 цайвар. */
function ensureContrast(base: Oklch, against: string[], dir: -1 | 1): { color: Oklch; adjusted: boolean } {
  let color = base;
  const passes = (c: Oklch) => against.every((s) => wcagContrast(hex(c), s) >= MIN_CONTRAST);
  if (passes(color)) return { color, adjusted: false };
  for (let i = 0; i < 100 && !passes(color); i++) {
    color = withL(color, color.l + dir * 0.01);
  }
  return { color, adjusted: true };
}

function fgFor(bgHex: string): string {
  return wcagContrast(bgHex, TEXT_ON_LIGHT) >= wcagContrast(bgHex, TEXT_ON_DARK) ? TEXT_ON_LIGHT : TEXT_ON_DARK;
}

export function isHexColor(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}

export function buildPalette(sourceHex: string): Palette {
  const parsed = isHexColor(sourceHex) ? parseHex(sourceHex) : undefined;
  if (!parsed) throw new RangeError(`Өнгө буруу: ${sourceHex}`);
  const base = toOklch(parsed) as Oklch;

  // Light: товч, холбоос цагаан/саарал дэвсгэр дээр уншигдах ёстой.
  const light = ensureContrast(base, [SURFACES.light.surface, SURFACES.light.bg], -1);
  const lightHex = hex(light.color);
  // Dark: бараан гадаргуу дээр уншигдах ёстой.
  const dark = ensureContrast(base, [SURFACES.dark.surface, SURFACES.dark.bg], 1);
  const darkHex = hex(dark.color);

  return {
    source: sourceHex.toLowerCase(),
    light: {
      primary: lightHex,
      'primary-hover': hex(withL(light.color, light.color.l - 0.06)),
      'primary-fg': fgFor(lightHex),
      soft: hex(withL(base, 0.96, 0.25)),
      'soft-fg': lightHex,
    },
    dark: {
      primary: darkHex,
      'primary-hover': hex(withL(dark.color, dark.color.l + 0.06)),
      'primary-fg': fgFor(darkHex),
      soft: hex(withL(base, 0.27, 0.35)),
      'soft-fg': hex(withL(dark.color, Math.max(dark.color.l, 0.82))),
    },
    adjusted: { light: light.adjusted, dark: dark.adjusted },
  };
}

const HEX_LOWER = /^#[0-9a-f]{6}$/;
const KEYS: (keyof ModePalette)[] = ['primary', 'primary-hover', 'primary-fg', 'soft', 'soft-fg'];

/**
 * <style>-д бичих CSS. Зөвхөн шалгасан hex утгаас үүсгэнэ — өөр ямар ч текст орохгүй (XSS-гүй).
 * Хадгалсан палитр гэмтсэн бол анхны өнгөөс дахин тооцоолно; тэр ч буруу бол null (платформын өнгө).
 */
export function brandCss(branding: { primary?: unknown; palette?: unknown } | null | undefined): string | null {
  let palette = branding?.palette as Palette | undefined;
  const valid = (p: Palette | undefined) =>
    !!p && (['light', 'dark'] as const).every((m) => KEYS.every((k) => HEX_LOWER.test(p[m]?.[k] ?? '')));
  if (!valid(palette)) {
    if (!isHexColor(branding?.primary)) return null;
    palette = buildPalette(branding.primary);
  }
  const p = palette as Palette;
  const vars = (['light', 'dark'] as const).flatMap((m) => KEYS.map((k) => `--brand-${m}-${k}:${p[m][k]}`)).join(';');
  return `:root{${vars}}`;
}
