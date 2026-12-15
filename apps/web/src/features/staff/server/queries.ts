import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export type StaffMember = {
  id: string;
  display_name: string | null;
  username: string;
  status: 'invited' | 'active' | 'disabled';
  role_code: string | null;
  branch_id: string | null;
};

type Row = {
  id: string;
  display_name: string | null;
  username: string;
  status: StaffMember['status'];
  role_assignments: {
    branch_id: string | null;
    valid_from: string;
    valid_until: string | null;
    roles: { code: string } | null;
  }[];
};

/** PIN-ээр нэвтэрдэг ажилтнууд (username-тэй гишүүд). Нэг асуулга, PIN-ийн багана уншихгүй. */
export const listStaff = cache(async (orgId: string): Promise<StaffMember[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('memberships')
    .select('id, display_name, username, status, role_assignments(branch_id, valid_from, valid_until, roles(code))')
    .eq('organization_id', orgId)
    .not('username', 'is', null)
    .order('display_name')
    .limit(500);
  const now = Date.now();
  // Түр эрх дууссан олголтыг алгасаж, эхний хүчинтэйг харуулна.
  const current = (r: Row) =>
    r.role_assignments.find(
      (a) => Date.parse(a.valid_from) <= now && (!a.valid_until || Date.parse(a.valid_until) > now),
    );
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    display_name: r.display_name,
    username: r.username,
    status: r.status,
    role_code: current(r)?.roles?.code ?? null,
    branch_id: current(r)?.branch_id ?? null,
  }));
});
