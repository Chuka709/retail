import 'server-only';
import type { ImportEntity } from '@retail/shared/import';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

/** 1.5 Импорт — унших. Жагсаалт 30 мөрөөр хязгаартай, тоолох асуулгагүй. RLS: imports.manage. */
export type BatchStatus = 'uploaded' | 'parsing' | 'validated' | 'committing' | 'committed' | 'failed' | 'rolled_back';
export type Batch = {
  id: string;
  entity: ImportEntity;
  file_name: string | null;
  status: BatchStatus;
  total_rows: number;
  new_rows: number;
  updated_rows: number;
  unchanged_rows: number;
  error_rows: number;
  committed_rows: number;
  checked_upto: number;
  created_at: string;
  committed_at: string | null;
  rolled_back_at: string | null;
};

const COLS =
  'id,entity,file_name,status,total_rows,new_rows,updated_rows,unchanged_rows,error_rows,committed_rows,checked_upto,created_at,committed_at,rolled_back_at';

export const listBatches = cache(async (orgId: string): Promise<Batch[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('import_batches')
    .select(COLS)
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
    .limit(30);
  return (data ?? []) as Batch[];
});

export const getBatch = cache(async (orgId: string, id: string): Promise<Batch | null> => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from('import_batches')
    .select(COLS)
    .eq('organization_id', orgId)
    .eq('id', id)
    .maybeSingle();
  return (data as Batch | null) ?? null;
});

/** Сүүлийн удаа энэ төрлийн файлыг ямар толгойгоор тааруулсан (дахин ашиглана). */
export const lastMapping = cache(async (orgId: string, entity: ImportEntity) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('import_batches')
    .select('mapping')
    .eq('organization_id', orgId)
    .eq('entity', entity)
    .in('status', ['committed', 'validated', 'committing'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.mapping as Record<string, string> | undefined) ?? null;
});
