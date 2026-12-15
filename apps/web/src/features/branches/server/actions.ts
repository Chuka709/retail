'use server';
import 'server-only';
import { fail, ok, type Result } from '@retail/shared/result';
import { branchSchema, deviceSchema, regionSchema } from '@retail/shared/schemas/branch';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

/**
 * Бүс, салбар, касс — нэг хүснэгтийн CRUD (CLAUDE.md §2: RLS бодлого + has_permission + аудит trigger).
 * Эрхийг DB шалгана; энд зөвхөн маягтын бүтэц.
 * INSERT … RETURNING хийхгүй: шинэ мөр branch_ids()-ийн агшин зурагт орохгүй тул RLS уншихыг хориглоно.
 * Иймд id-г сервер өөрөө үүсгэнэ.
 */
export type FormState = (Result<{ id?: string }> & { values?: Record<string, string>; at?: number }) | null;

const fieldErrors = (error: z.ZodError) => z.flattenError(error).fieldErrors as Record<string, string[]>;
const str = (form: FormData, key: string) => form.get(key)?.toString() ?? '';
const uuid = z.uuid();
const pick = (form: FormData, keys: readonly string[]) =>
  Object.fromEntries(keys.map((k) => [k, str(form, k)])) as Record<string, string>;

function dbError(error: { code?: string; hint?: string | null }, values: Record<string, string>): FormState {
  // 23505 = код давхардсан (unique), 23514 = DB-ийн check
  if (error.code === '23505') return { ...fail('validation', { code: ['errors.code_taken'] }), values, at: Date.now() };
  if (error.code === '23514') return { ...fail('errors.generic'), values, at: Date.now() };
  return { ...fail(`errors.${errorKey(error)}`), values, at: Date.now() };
}

const BRANCH_FIELDS = [
  'code',
  'name',
  'kind',
  'status',
  'regionId',
  'province',
  'district',
  'khoroo',
  'addressLine',
  'phone',
  'lat',
  'lng',
] as const;

export async function saveBranchAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = pick(form, BRANCH_FIELDS);
  const orgId = uuid.safeParse(str(form, 'orgId'));
  const slug = str(form, 'slug');
  const branchId = str(form, 'branchId');
  if (!orgId.success || (branchId && !uuid.safeParse(branchId).success)) return { ...fail('errors.generic'), values };
  const parsed = branchSchema.safeParse(values);
  if (!parsed.success) return { ...fail('validation', fieldErrors(parsed.error)), values, at: Date.now() };
  const b = parsed.data;
  const row = {
    code: b.code,
    name: b.name,
    kind: b.kind,
    status: b.status,
    region_id: b.regionId ?? null,
    province: b.province ?? null,
    district: b.district ?? null,
    khoroo: b.khoroo ?? null,
    address_line: b.addressLine ?? null,
    phone: b.phone ?? null,
    lat: b.lat ?? null,
    lng: b.lng ?? null,
  };

  const supabase = await createClient();
  const id = branchId || crypto.randomUUID();
  const { error } = branchId
    ? await supabase.from('branches').update(row).eq('id', branchId).eq('organization_id', orgId.data)
    : await supabase.from('branches').insert({ id, organization_id: orgId.data, ...row });
  if (error) return dbError(error, values);

  revalidatePath(`/${slug}`, 'layout'); // салбар сонгогч, get_session_context
  if (!branchId) redirect(`/${slug}/branches/${id}?created=1`);
  return { ...ok({ id }), at: Date.now() };
}

/** Салбарыг архивлах / сэргээх (устгахгүй — борлуулалтын түүх хадгалагдана). */
export async function setBranchArchivedAction(form: FormData): Promise<void> {
  const id = uuid.safeParse(str(form, 'branchId'));
  if (!id.success) return;
  const archive = str(form, 'archive') === 'true';
  const supabase = await createClient();
  await supabase
    .from('branches')
    .update({ archived_at: archive ? new Date().toISOString() : null })
    .eq('id', id.data);
  revalidatePath(`/${str(form, 'slug')}`, 'layout');
}

export async function saveRegionAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = pick(form, ['name', 'code']);
  const orgId = uuid.safeParse(str(form, 'orgId'));
  if (!orgId.success) return { ...fail('errors.generic'), values };
  const parsed = regionSchema.safeParse(values);
  if (!parsed.success) return { ...fail('validation', fieldErrors(parsed.error)), values, at: Date.now() };
  const supabase = await createClient();
  const { error } = await supabase
    .from('regions')
    .insert({ organization_id: orgId.data, name: parsed.data.name, code: parsed.data.code ?? null });
  if (error) {
    if (error.code === '23505')
      return { ...fail('validation', { name: ['errors.region_taken'] }), values, at: Date.now() };
    return dbError(error, values);
  }
  revalidatePath(`/${str(form, 'slug')}/branches`);
  return { ...ok({}), at: Date.now() };
}

export async function setRegionArchivedAction(form: FormData): Promise<void> {
  const id = uuid.safeParse(str(form, 'regionId'));
  if (!id.success) return;
  const supabase = await createClient();
  await supabase
    .from('regions')
    .update({ archived_at: str(form, 'archive') === 'true' ? new Date().toISOString() : null })
    .eq('id', id.data);
  revalidatePath(`/${str(form, 'slug')}/branches`);
}

export async function saveDeviceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = pick(form, ['code', 'name', 'ebarimtPosNo']);
  const orgId = uuid.safeParse(str(form, 'orgId'));
  const branchId = uuid.safeParse(str(form, 'branchId'));
  if (!orgId.success || !branchId.success) return { ...fail('errors.generic'), values };
  const parsed = deviceSchema.safeParse(values);
  if (!parsed.success) return { ...fail('validation', fieldErrors(parsed.error)), values, at: Date.now() };
  const supabase = await createClient();
  const { error } = await supabase.from('devices').insert({
    id: crypto.randomUUID(),
    organization_id: orgId.data,
    branch_id: branchId.data,
    code: parsed.data.code,
    name: parsed.data.name,
    ebarimt_pos_no: parsed.data.ebarimtPosNo ?? null,
  });
  if (error) return dbError(error, values);
  revalidatePath(`/${str(form, 'slug')}/branches/${branchId.data}`);
  return { ...ok({}), at: Date.now() };
}

export async function setDeviceArchivedAction(form: FormData): Promise<void> {
  const id = uuid.safeParse(str(form, 'deviceId'));
  const branchId = uuid.safeParse(str(form, 'branchId'));
  if (!id.success || !branchId.success) return;
  const supabase = await createClient();
  await supabase
    .from('devices')
    .update({ archived_at: str(form, 'archive') === 'true' ? new Date().toISOString() : null })
    .eq('id', id.data);
  revalidatePath(`/${str(form, 'slug')}/branches/${branchId.data}`);
}
