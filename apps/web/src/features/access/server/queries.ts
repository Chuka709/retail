import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export type Permission = { code: string; module: string; description: string };

export type RoleRow = {
  id: string;
  code: string;
  name: string;
  is_system: boolean;
  archived_at: string | null;
  permissions: string[];
  /** Системийн загвараас өөрчлөгдсөн эсэх (зөвхөн is_system үүрэгт). */
  changed: boolean;
  holders: number;
};

export type Assignment = {
  id: string;
  role_id: string;
  region_id: string | null;
  branch_id: string | null;
  valid_from: string;
  valid_until: string | null;
};

export type Member = {
  id: string;
  name: string;
  username: string | null;
  email: string | null;
  status: 'invited' | 'active' | 'disabled';
  assignments: Assignment[];
};

/** Хүчинтэй (эхэлсэн, дуусаагүй) олголт. Дууссан түр эрх жагсаалтад харагдахгүй. */
export function isActive(a: Pick<Assignment, 'valid_from' | 'valid_until'>, now = Date.now()): boolean {
  return Date.parse(a.valid_from) <= now && (!a.valid_until || Date.parse(a.valid_until) > now);
}

export const listPermissions = cache(async (): Promise<Permission[]> => {
  const supabase = await createClient();
  const { data } = await supabase.from('permissions').select('code, module, description').order('code');
  return (data ?? []) as Permission[];
});

type RoleDb = {
  id: string;
  code: string;
  name: string;
  is_system: boolean;
  archived_at: string | null;
  role_permissions: { permission_code: string }[];
};

/** Байгууллагын үүргүүд + зөвшөөрөл + эзэмшигчийн тоо. 3 жижиг асуулга, мөр цөөн. */
export const listRoles = cache(async (orgId: string): Promise<RoleRow[]> => {
  const supabase = await createClient();
  const cols = 'id, code, name, is_system, archived_at, role_permissions(permission_code)';
  const [own, templates, held] = await Promise.all([
    supabase.from('roles').select(cols).eq('organization_id', orgId).order('created_at').limit(200),
    supabase.from('roles').select(cols).is('organization_id', null),
    supabase
      .from('role_assignments')
      .select('role_id, valid_until')
      .eq('organization_id', orgId)
      .or(`valid_until.is.null,valid_until.gt.${new Date().toISOString()}`)
      .limit(5000),
  ]);
  const template = new Map(
    ((templates.data ?? []) as RoleDb[]).map((r) => [r.code, r.role_permissions.map((p) => p.permission_code)]),
  );
  const holders = new Map<string, number>();
  for (const a of (held.data ?? []) as { role_id: string }[]) holders.set(a.role_id, (holders.get(a.role_id) ?? 0) + 1);
  return ((own.data ?? []) as RoleDb[]).map((r) => {
    const permissions = r.role_permissions.map((p) => p.permission_code).sort();
    const base = template.get(r.code);
    const changed =
      r.is_system && !!base && (base.length !== permissions.length || base.some((p) => !permissions.includes(p)));
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      is_system: r.is_system,
      archived_at: r.archived_at,
      permissions,
      changed,
      holders: holders.get(r.id) ?? 0,
    };
  });
});

type MemberDb = {
  id: string;
  user_id: string | null;
  display_name: string | null;
  username: string | null;
  invited_email: string | null;
  status: Member['status'];
  role_assignments: Assignment[];
};

const MEMBER_COLS =
  'id, user_id, display_name, username, invited_email, status, role_assignments(id, role_id, region_id, branch_id, valid_from, valid_until)';

async function withNames(rows: MemberDb[]): Promise<Member[]> {
  const ids = rows.flatMap((r) => (r.user_id && !r.display_name ? [r.user_id] : []));
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const supabase = await createClient();
    const { data } = await supabase.from('profiles').select('id, full_name').in('id', ids);
    for (const p of (data ?? []) as { id: string; full_name: string | null }[]) {
      if (p.full_name) names.set(p.id, p.full_name);
    }
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.display_name ?? (r.user_id ? names.get(r.user_id) : undefined) ?? r.invited_email ?? r.username ?? '—',
    username: r.username,
    email: r.invited_email,
    status: r.status,
    assignments: r.role_assignments,
  }));
}

export const listMembers = cache(async (orgId: string): Promise<Member[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('memberships')
    .select(MEMBER_COLS)
    .eq('organization_id', orgId)
    .order('created_at')
    .limit(500);
  return withNames((data ?? []) as unknown as MemberDb[]);
});

export const getMember = cache(async (orgId: string, id: string): Promise<Member | null> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from('memberships')
    .select(MEMBER_COLS)
    .eq('organization_id', orgId)
    .eq('id', id)
    .maybeSingle();
  if (!data) return null;
  const [m] = await withNames([data as unknown as MemberDb]);
  return m ?? null;
});
