/** «2026-12-15 14:30» — Улаанбаатарын цагаар (сервер, хөтөч хоёрт ижил). */
const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ulaanbaatar',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  return fmt.format(new Date(iso)).replace(',', '');
}
