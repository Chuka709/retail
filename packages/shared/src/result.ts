/** Server Action-ийн үр дүн. Exception шидэхгүй (04-frontend-structure §4). */
export type Result<T> =
  { ok: true; data: T } | { ok: false; code: string; message?: string; fieldErrors?: Record<string, string[]> };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });
export const fail = (code: string, fieldErrors?: Record<string, string[]>): Result<never> =>
  fieldErrors ? { ok: false, code, fieldErrors } : { ok: false, code };
