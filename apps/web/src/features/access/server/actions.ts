'use server';
import 'server-only';
import { fail, ok, type Result } from '@retail/shared/result';
import { assignmentSchema, roleSchema } from '@retail/shared/schemas/branch';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

/**
 * Үүрэг, эрх олголт — зөвхөн security definer RPC-ээр (save_role, assign_role, …).
 * Эрх, хүрээ, «өөрт байхгүй эрхийг олгохгүй», «сүүлийн админ» зэргийг DB шалгана.
 */
export type FormState = (Result<{ id?: string }> & { values?: Record<string, string>; at?: number }) | null;

const fieldErrors = (error: z.ZodError) => z.flattenError(error).fieldErrors as Record<string, string[]>;
const str = (form: FormData, key: string) => form.get(key)?.toString() ?? '';
const uuid = z.uuid();
const membersPath = (slug: string) => `/${slug}/members`;

export async function saveRoleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { name: str(form, 'name') };
  const orgId = uuid.safeParse(str(form, 'orgId'));
  const roleId = str(form, 'roleId');
  const slug = str(form, 'slug');
  if (!orgId.success || (roleId && !uuid.safeParse(roleId).success)) return { ...fail('errors.generic'), values };
  const parsed = roleSchema.safeParse({ name: values.name, permissions: form.getAll('permissions').map(String) });
  if (!parsed.success) return { ...fail('validation', fieldErrors(parsed.error)), values, at: Date.now() };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('save_role', {
    p_org: orgId.data,
    p: { id: roleId || null, name: parsed.data.name, permissions: parsed.data.permissions },
  });
  if (error) {
    const key = errorKey(error);
    if (key === 'roles.name_taken' || key === 'roles.bad_name') {
      return { ...fail('validation', { name: [`errors.${key}`] }), values, at: Date.now() };
    }
    return { ...fail(`errors.${key}`), values, at: Date.now() };
  }
  revalidatePath(membersPath(slug), 'layout');
  if (!roleId) redirect(`${membersPath(slug)}/roles/${(data as { id: string }).id}?created=1`);
  return { ...ok({}), at: Date.now() };
}

export async function archiveRoleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const roleId = uuid.safeParse(str(form, 'roleId'));
  const slug = str(form, 'slug');
  if (!roleId.success) return fail('errors.generic');
  const supabase = await createClient();
  const { error } = await supabase.rpc('archive_role', { p_role: roleId.data });
  if (error) return { ...fail(`errors.${errorKey(error)}`), at: Date.now() };
  revalidatePath(membersPath(slug), 'layout');
  redirect(`${membersPath(slug)}/roles`);
}

export async function assignRoleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const keys = ['membershipId', 'roleId', 'scope', 'regionId', 'branchId', 'until'] as const;
  const values = Object.fromEntries(keys.map((k) => [k, str(form, k)])) as Record<string, string>;
  const orgId = uuid.safeParse(str(form, 'orgId'));
  const slug = str(form, 'slug');
  if (!orgId.success) return { ...fail('errors.generic'), values };
  const parsed = assignmentSchema.safeParse(values);
  if (!parsed.success) return { ...fail('validation', fieldErrors(parsed.error)), values, at: Date.now() };

  const a = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('assign_role', {
    p_org: orgId.data,
    p: {
      membership_id: a.membershipId,
      role_id: a.roleId,
      region_id: a.regionId ?? null,
      branch_id: a.branchId ?? null,
      valid_until: a.validUntil ?? null,
    },
  });
  if (error) {
    const key = errorKey(error);
    if (key === 'roles.bad_until')
      return { ...fail('validation', { until: [`errors.${key}`] }), values, at: Date.now() };
    return { ...fail(`errors.${key}`), values, at: Date.now() };
  }
  revalidatePath(membersPath(slug), 'layout');
  return { ...ok({}), at: Date.now() };
}

export async function endAssignmentAction(_prev: FormState, form: FormData): Promise<FormState> {
  const id = uuid.safeParse(str(form, 'assignmentId'));
  const slug = str(form, 'slug');
  if (!id.success) return fail('errors.generic');
  const supabase = await createClient();
  const { error } = await supabase.rpc('end_role_assignment', { p_assignment: id.data });
  if (error) return { ...fail(`errors.${errorKey(error)}`), at: Date.now() };
  revalidatePath(membersPath(slug), 'layout');
  return { ...ok({}), at: Date.now() };
}
