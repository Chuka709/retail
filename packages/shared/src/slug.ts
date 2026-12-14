/**
 * Байгууллагын URL нэр. «Номин Холдинг» → «nomin-holding».
 * DB-ийн organizations.slug-ийн шалгалттай яг ижил дүрэм (03-database-schema.md).
 */
const MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'j',
  з: 'z',
  и: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  ө: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ү: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sh',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

export const RESERVED_SLUGS = [
  'admin',
  'api',
  'app',
  'pos',
  'login',
  'logout',
  'invite',
  'onboarding',
  'settings',
  'help',
  'support',
  'static',
  'assets',
  'www',
  'mail',
  'status',
  'docs',
  'auth',
] as const;

export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export function slugify(name: string): string {
  const latin = Array.from(name.toLowerCase().normalize('NFC'))
    .map((ch) => MAP[ch] ?? ch)
    .join('')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
  return latin
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug) && !(RESERVED_SLUGS as readonly string[]).includes(slug);
}
