import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export type Region = { id: string; name: string; code: string | null; archived_at: string | null };

export type BranchRow = {
  id: string;
  code: string;
  name: string;
  kind: 'store' | 'warehouse' | 'service_point';
  status: 'active' | 'temporarily_closed' | 'archived';
  region_id: string | null;
  province: string | null;
  district: string | null;
  khoroo: string | null;
  address_line: string | null;
  phone: string | null;
  lat: number | null;
  lng: number | null;
  archived_at: string | null;
  device_count: number;
};

export type Device = {
  id: string;
  code: string;
  name: string;
  ebarimt_pos_no: string | null;
  last_seen_at: string | null;
  archived_at: string | null;
};

const BRANCH_COLS =
  'id, code, name, kind, status, region_id, province, district, khoroo, address_line, phone, lat, lng, archived_at';

type Raw = Omit<BranchRow, 'device_count' | 'lat' | 'lng'> & {
  lat: string | number | null;
  lng: string | number | null;
  devices?: { count: number }[];
};

const toRow = (r: Raw): BranchRow => ({
  ...r,
  // numeric(9,6) PostgREST-ээс тоо эсвэл текстээр ирж болно.
  lat: r.lat === null ? null : Number(r.lat),
  lng: r.lng === null ? null : Number(r.lng),
  device_count: r.devices?.[0]?.count ?? 0,
});

/** Хэрэглэгчийн хамрах хүрээн дэх салбарууд (RLS: branch_ids()). Нэг асуулга, кассын тоо агрегатаар. */
export const listBranches = cache(async (orgId: string): Promise<BranchRow[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('branches')
    .select(`${BRANCH_COLS}, devices(count)`)
    .eq('organization_id', orgId)
    .is('devices.archived_at', null)
    .order('code')
    .limit(500);
  return ((data ?? []) as unknown as Raw[]).map(toRow);
});

export const getBranch = cache(async (orgId: string, id: string): Promise<BranchRow | null> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('branches')
    .select(BRANCH_COLS)
    .eq('organization_id', orgId)
    .eq('id', id)
    .maybeSingle();
  return data ? toRow(data as unknown as Raw) : null;
});

export const listRegions = cache(async (orgId: string): Promise<Region[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('regions')
    .select('id, name, code, archived_at')
    .eq('organization_id', orgId)
    .order('name')
    .limit(200);
  return (data ?? []) as Region[];
});

export const listDevices = cache(async (branchId: string): Promise<Device[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('devices')
    .select('id, code, name, ebarimt_pos_no, last_seen_at, archived_at')
    .eq('branch_id', branchId)
    .order('code')
    .limit(100);
  return (data ?? []) as Device[];
});

/**
 * Энэ салбарт хүчинтэй миний зөвшөөрлүүд (байгууллага | салбарын бүс | салбар хүрээтэй олголтоос).
 * get_session_context-ийн branch_permissions бүх салбарын нийлбэр тул салбарын хуудсанд энэ нарийвчилсныг ашиглана.
 * Эрхийг эцэст нь DB (RLS) шалгана; энэ нь зөвхөн товч харуулах эсэхэд.
 */
export const myPermissionsAt = cache(
  async (membershipId: string, branch: { id: string; region_id: string | null }): Promise<string[]> => {
    const supabase = await createClient();
    const scope = [
      'and(branch_id.is.null,region_id.is.null)',
      `branch_id.eq.${branch.id}`,
      ...(branch.region_id ? [`region_id.eq.${branch.region_id}`] : []),
    ].join(',');
    const { data } = await supabase
      .from('role_assignments')
      .select('valid_from, valid_until, roles(role_permissions(permission_code))')
      .eq('membership_id', membershipId)
      .or(scope)
      .limit(50);
    const now = Date.now();
    const rows = (data ?? []) as unknown as {
      valid_from: string;
      valid_until: string | null;
      roles: { role_permissions: { permission_code: string }[] } | null;
    }[];
    const live = rows.filter(
      (r) => Date.parse(r.valid_from) <= now && (!r.valid_until || Date.parse(r.valid_until) > now),
    );
    return [...new Set(live.flatMap((r) => r.roles?.role_permissions.map((p) => p.permission_code) ?? []))];
  },
);
