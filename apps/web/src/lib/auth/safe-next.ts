/** Нэвтэрсний дараа зөвхөн дотоод зам руу буцаана (нээлттэй redirect-ээс хамгаална). */
export function safeNext(next: string | undefined | null): string {
  if (!next?.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  return next;
}
