'use client';
import type { ImportEntity, ImportField, RowError } from '@retail/shared/import';
import { IMPORT_STAGE_CHUNK } from '@retail/shared/import';
import { createClient } from '@/lib/supabase/browser';

/**
 * Импортын RPC-г хөтчөөс Supabase руу шууд дуудна (Vercel функц ачаалахгүй).
 * Хүнд ажлыг хэсэгчилж дуудна: нэг дуудлага 8 секундын хязгаараас хол (дотооддоо ≤ 2 сек).
 * Сүлжээ тасарвал 3 хүртэл дахин оролдоно; сервер мөрийг давхар бичихгүй (on conflict, skip locked).
 */
export type RpcError = { hint?: string | null; code?: string | null; message?: string };
export type Progress = (done: number, total: number) => void;

export type StageRow = {
  row_no: number;
  raw: Partial<Record<ImportField, string>>;
  normalized: Partial<Record<ImportField, string>>;
  errors: RowError[];
};

export type RowStatus = 'new' | 'update' | 'unchanged' | 'error' | 'skipped';
export type BatchRow = {
  row_no: number;
  status: RowStatus | null;
  raw: Partial<Record<ImportField, string>>;
  normalized: Record<string, unknown> | null;
  errors: RowError[] | null;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await createClient().rpc(fn, args);
    if (!error) return data as T;
    lastErr = error;
    // Хэрэглэгчид хамаарах алдаа (hint/код) бол шууд буцаана; сүлжээ, түр алдаа бол хүлээгээд дахин.
    const transient = !error.hint && (!error.code || error.code === '57014' || error.code.startsWith('08'));
    if (!transient) break;
    await sleep(800 * (attempt + 1));
  }
  throw lastErr;
}

export type CreateResult =
  { id: string } | { duplicate_of: { id: string; committed_at: string | null; entity: ImportEntity } };

export function createBatch(
  orgId: string,
  p: {
    entity: ImportEntity;
    fileName: string;
    sha256: string;
    mapping: Partial<Record<ImportField, string>>;
    totalRows: number;
  },
) {
  return rpc<CreateResult>('import_create_batch', {
    p_org: orgId,
    p: {
      entity: p.entity,
      file_name: p.fileName,
      file_sha256: p.sha256,
      mapping: p.mapping,
      total_rows: p.totalRows,
    },
  });
}

export async function stageRows(batchId: string, rows: StageRow[], onProgress: Progress) {
  for (let i = 0; i < rows.length; i += IMPORT_STAGE_CHUNK) {
    await rpc<number>('import_stage_rows', { p_batch: batchId, p_rows: rows.slice(i, i + IMPORT_STAGE_CHUNK) });
    onProgress(Math.min(i + IMPORT_STAGE_CHUNK, rows.length), rows.length);
  }
}

export type Counts = { new: number; update: number; unchanged: number; error: number };

export async function validateBatch(batchId: string, onProgress: Progress): Promise<Counts> {
  for (;;) {
    const r = await rpc<{ done: false; checked: number; total: number } | ({ done: true } & Counts)>(
      'import_validate',
      { p_batch: batchId },
    );
    if (r.done) return r;
    onProgress(r.checked, r.total);
  }
}

type Step = { done: boolean; total: number } & Record<string, unknown>;

async function loop(fn: string, batchId: string, key: 'committed' | 'reverted', onProgress: Progress) {
  for (;;) {
    const r = await rpc<Step>(fn, { p_batch: batchId });
    onProgress(Number(r[key] ?? 0), r.total);
    if (r.done) return r;
  }
}

export const commitBatch = (batchId: string, onProgress: Progress) =>
  loop('import_commit', batchId, 'committed', onProgress);
export const rollbackBatch = (batchId: string, onProgress: Progress) =>
  loop('import_rollback', batchId, 'reverted', onProgress);
export const discardBatch = (batchId: string) => rpc<void>('import_discard', { p_batch: batchId });

export const ROWS_PAGE = 50;

/** Урьдчилан харах: 50 мөрөөр, шаардлагатай баганыг л авна (RLS: imports.manage). */
export async function fetchRows(
  batchId: string,
  status: RowStatus | null,
  page: number,
): Promise<{ rows: BatchRow[]; hasMore: boolean }> {
  let q = createClient()
    .from('import_rows')
    .select('row_no,status,raw,normalized,errors')
    .eq('batch_id', batchId)
    .order('row_no')
    .range(page * ROWS_PAGE, page * ROWS_PAGE + ROWS_PAGE);
  if (status) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []) as BatchRow[];
  return { rows: rows.slice(0, ROWS_PAGE), hasMore: rows.length > ROWS_PAGE };
}

/** Алдаатай мөрүүдийг бүгдийг нь (1000-аар) — засаад дахин оруулах файл бэлдэхэд. */
export async function fetchAllErrorRows(batchId: string): Promise<BatchRow[]> {
  const out: BatchRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await createClient()
      .from('import_rows')
      .select('row_no,status,raw,normalized,errors')
      .eq('batch_id', batchId)
      .eq('status', 'error')
      .order('row_no')
      .range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as BatchRow[]));
    if (!data || data.length < 1000) return out;
  }
}

/** Алдаатай мөрийг засах, олдоогүй утгыг солих, алгасах. Дараа нь validateBatch дуудна. */
export type FixPayload = {
  rows?: {
    row_no: number;
    raw: Partial<Record<ImportField, string>>;
    normalized: Partial<Record<ImportField, string>>;
  }[];
  replace?: { field: 'branch' | 'unit' | 'sku'; from: string; to: string };
  skip?: number[];
  unskip?: number[];
};
export const fixRows = (batchId: string, p: FixPayload) =>
  rpc<{ changed: number; status: string; rows?: number[] }>('import_fix_rows', { p_batch: batchId, p });

/** Засварын дараа: засагдсан мөрүүдээс алдаатай хэвээр үлдсэнийг л уншина (≤ 200 мөр, egress бага). */
export async function fetchStillErrors(batchId: string, rowNos: number[]): Promise<BatchRow[]> {
  if (rowNos.length === 0) return [];
  const { data, error } = await createClient()
    .from('import_rows')
    .select('row_no,status,raw,normalized,errors')
    .eq('batch_id', batchId)
    .eq('status', 'error')
    .in('row_no', rowNos.slice(0, 200))
    .order('row_no')
    .limit(200);
  if (error) throw error;
  return (data ?? []) as BatchRow[];
}

export type UnknownValue = { field: 'branch' | 'unit' | 'sku'; value: string; count: number };
export const unknownValues = (batchId: string) => rpc<UnknownValue[]>('import_unknown_values', { p_batch: batchId });
