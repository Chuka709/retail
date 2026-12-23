import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export type ApiKeyRow = {
  id: string;
  name: string;
  key_prefix: string;
  branch_ids: string[] | null;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
};

/** API түлхүүрүүд (hash баганагүй). RLS: integrations.manage. */
export const listApiKeys = cache(async (orgId: string): Promise<ApiKeyRow[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('api_keys')
    .select('id,name,key_prefix,branch_ids,expires_at,last_used_at,revoked_at,created_at')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
    .limit(100);
  return (data ?? []) as ApiKeyRow[];
});
