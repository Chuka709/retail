'use server';
import 'server-only';
import { fail, ok, type Result } from '@retail/shared/result';
import { newPin, staffCreate } from '@retail/shared/schemas/auth';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

/** Ажилтан нэмэх, PIN солих, идэвхгүй болгох. Эрх (members.manage) RPC дотор шалгагдана. */
export type StaffState = (Result<{ username?: string }> & { values?: Record<string, string>; at?: number }) | null;

const fieldErrors = (error: z.ZodError) => z.flattenError(error).fieldErrors as Record<string, string[]>;
const str = (form: FormData, key: string) => form.get(key)?.toString() ?? '';
const uuid = z.uuid();
const pathOf = (form: FormData) => `/${str(form, 'slug')}/staff`;

export async function createStaffAction(_prev: StaffState, form: FormData): Promise<StaffState> {
  const values = {
    displayName: str(form, 'displayName'),
    username: str(form, 'username'),
    role: str(form, 'role'),
    branchId: str(form, 'branchId'),
  };
  const orgId = uuid.safeParse(str(form, 'orgId'));
  const parsed = staffCreate.safeParse({ ...values, pin: str(form, 'pin') });
  if (!orgId.success) return { ...fail('errors.generic'), values };
  if (!parsed.success) return { ...fail('validation', fieldErrors(parsed.error)), values, at: Date.now() };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_staff_member', {
    p_org: orgId.data,
    p: {
      display_name: parsed.data.displayName,
      username: parsed.data.username,
      pin: parsed.data.pin,
      role: parsed.data.role,
      branch_id: parsed.data.branchId ?? null,
    },
  });
  if (error) {
    const key = errorKey(error);
    if (key === 'staff.username_taken')
      return { ...fail('validation', { username: [`errors.${key}`] }), values, at: Date.now() };
    return { ...fail(`errors.${key}`), values, at: Date.now() };
  }
  revalidatePath(pathOf(form));
  return { ...ok({ username: (data as { username: string }).username }), at: Date.now() };
}

export async function resetPinAction(_prev: StaffState, form: FormData): Promise<StaffState> {
  const id = uuid.safeParse(str(form, 'membershipId'));
  const pin = newPin.safeParse(str(form, 'pin'));
  if (!id.success) return fail('errors.generic');
  if (!pin.success)
    return { ...fail('validation', { pin: [pin.error.issues[0]?.message ?? 'errors.pin_format'] }), at: Date.now() };
  const supabase = await createClient();
  const { error } = await supabase.rpc('reset_staff_pin', { p_membership: id.data, p_pin: pin.data });
  if (error) return { ...fail(`errors.${errorKey(error)}`), at: Date.now() };
  revalidatePath(pathOf(form));
  return { ...ok({}), at: Date.now() };
}

export async function setStaffActiveAction(form: FormData): Promise<void> {
  const id = uuid.safeParse(str(form, 'membershipId'));
  if (!id.success) return;
  const supabase = await createClient();
  await supabase.rpc('set_staff_active', { p_membership: id.data, p_active: str(form, 'active') === 'true' });
  revalidatePath(pathOf(form));
}
