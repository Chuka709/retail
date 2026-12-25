import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export type PosDevice = {
  id: string;
  branch_id: string;
  code: string;
  name: string;
  /** Энэ кассын нээлттэй ээлж (хэний ч байсан). */
  shift: { id: string; opened_by: string; business_date: string; opening_cash: string } | null;
};

/** Хэрэглэгчийн харж болох салбаруудын касс, нээлттэй ээлжтэй нь. RLS: салбарын хүрээ. */
export const listPosDevices = cache(async (orgId: string): Promise<PosDevice[]> => {
  const supabase = await createClient();
  const [{ data: devices }, { data: shifts }] = await Promise.all([
    supabase
      .from('devices')
      .select('id,branch_id,code,name')
      .eq('organization_id', orgId)
      .is('archived_at', null)
      .order('code'),
    supabase
      .from('shifts')
      .select('id,device_id,opened_by,business_date,opening_cash')
      .eq('organization_id', orgId)
      .eq('status', 'open'),
  ]);
  const open = new Map(
    (shifts ?? []).map((s) => [
      s.device_id as string,
      {
        id: s.id as string,
        opened_by: s.opened_by as string,
        business_date: s.business_date as string,
        opening_cash: String(s.opening_cash),
      },
    ]),
  );
  return ((devices ?? []) as Omit<PosDevice, 'shift'>[]).map((d) => ({ ...d, shift: open.get(d.id) ?? null }));
});
