'use server';
import 'server-only';
import { fail, ok, type Result } from '@retail/shared/result';
import {
  branchPriceSchema,
  brandSchema,
  categorySchema,
  issuesByPath,
  productSchema,
  toUpsertPayload,
  unitSchema,
} from '@retail/shared/schemas/catalog';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

/**
 * 1.4 Каталог — бичих. Бараа, үнэ нь зөвхөн RPC-ээр (олон хүснэгт, мөнгө: CLAUDE.md §2);
 * ангилал, брэнд, нэгж нь нэг хүснэгтийн CRUD (RLS + catalog.manage). Эрхийг DB шалгана.
 */
export type FormState = (Result<{ id?: string }> & { values?: Record<string, string>; at?: number }) | null;

const uuid = z.uuid();
const str = (form: FormData, key: string) => form.get(key)?.toString() ?? '';
const fieldErrors = (error: z.ZodError) => z.flattenError(error).fieldErrors as Record<string, string[]>;
const failed = (code: string, values: Record<string, string>, fields?: Record<string, string[]>): FormState => ({
  ...fail(code, fields),
  values,
  at: Date.now(),
});

/** DB-ийн hint-ийг талбарын алдаа болгоно (маягтын тохирох талбарын доор харагдана). */
const FIELD_OF_HINT: Record<string, string> = {
  'catalog.bad_name': 'name',
  'catalog.bad_unit': 'baseUnitId',
  'catalog.bad_category': 'categoryId',
  'catalog.bad_brand': 'brandId',
};

function dbFail(error: { code?: string; hint?: string | null }, values: Record<string, string>): FormState {
  const key = errorKey(error);
  const field = FIELD_OF_HINT[key];
  return field ? failed('validation', values, { [field]: [`errors.${key}`] }) : failed(`errors.${key}`, values);
}

/** Барааны маягт: энгийн талбарууд FormData-аар, хувилбар/савлагаа JSON-оор (динамик мөрүүд). */
export async function saveProductAction(_prev: FormState, form: FormData): Promise<FormState> {
  const keys = ['name', 'kind', 'categoryId', 'brandId', 'baseUnitId', 'vatType', 'classificationCode', 'description'];
  const values: Record<string, string> = Object.fromEntries(keys.map((k) => [k, str(form, k)]));
  values.variants = str(form, 'variants');
  values.packs = str(form, 'packs');
  values.cityTaxApplies = str(form, 'cityTaxApplies');
  values.trackStock = str(form, 'trackStock');

  const orgId = uuid.safeParse(str(form, 'orgId'));
  const productId = str(form, 'productId');
  const slug = str(form, 'slug');
  if (!orgId.success || (productId && !uuid.safeParse(productId).success)) return failed('errors.generic', values);

  let variants: unknown;
  let packs: unknown;
  try {
    variants = JSON.parse(values.variants || '[]');
    packs = JSON.parse(values.packs || '[]');
  } catch {
    return failed('errors.generic', values);
  }
  const parsed = productSchema.safeParse({
    ...Object.fromEntries(keys.map((k) => [k, values[k]])),
    id: productId,
    kind: values.kind || 'goods',
    vatType: values.vatType || 'standard',
    cityTaxApplies: values.cityTaxApplies === 'on',
    trackStock: values.trackStock === 'on',
    variants,
    packs,
  });
  if (!parsed.success) return failed('validation', values, issuesByPath(parsed.error));

  const supabase = await createClient();
  const withPrices = str(form, 'canPrice') === '1';
  const { data, error } = await supabase.rpc('upsert_product', {
    p_org: orgId.data,
    p: toUpsertPayload(parsed.data, withPrices),
  });
  if (error) return dbFail(error, values);

  const id = (data as string) ?? productId;
  revalidatePath(`/${slug}/products`, 'layout');
  if (!productId) redirect(`/${slug}/products/${id}?created=1`);
  return { ...ok({ id }), at: Date.now() };
}

/** Барааг архивлах / сэргээх (устгахгүй: борлуулалтын түүх хадгалагдана). */
export async function setProductArchivedAction(form: FormData): Promise<void> {
  const id = uuid.safeParse(str(form, 'productId'));
  if (!id.success) return;
  const supabase = await createClient();
  await supabase
    .from('products')
    .update({ archived_at: str(form, 'archive') === 'true' ? new Date().toISOString() : null })
    .eq('id', id.data);
  revalidatePath(`/${str(form, 'slug')}/products`, 'layout');
}

/** Салбарын тусгай үнэ: хоосон = хасах (үндсэн үнэ үйлчилнэ). Эрхийг салбар тус бүрээр DB шалгана. */
export async function setBranchPriceAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { price: str(form, 'price') };
  const orgId = uuid.safeParse(str(form, 'orgId'));
  const parsed = branchPriceSchema.safeParse({
    variantId: str(form, 'variantId'),
    branchId: str(form, 'branchId'),
    price: values.price,
  });
  if (!orgId.success) return failed('errors.generic', values);
  if (!parsed.success) return failed('validation', values, fieldErrors(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_variant_price', {
    p_org: orgId.data,
    p: { variant_id: parsed.data.variantId, branch_id: parsed.data.branchId, price: parsed.data.price ?? null },
  });
  if (error) return dbFail(error, values);
  revalidatePath(`/${str(form, 'slug')}/products/${str(form, 'productId')}`);
  return { ...ok({}), at: Date.now() };
}

export async function saveCategoryAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { name: str(form, 'name'), parentId: str(form, 'parentId') };
  const orgId = uuid.safeParse(str(form, 'orgId'));
  if (!orgId.success) return failed('errors.generic', values);
  const parsed = categorySchema.safeParse(values);
  if (!parsed.success) return failed('validation', values, fieldErrors(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from('categories').insert({
    id: crypto.randomUUID(),
    organization_id: orgId.data,
    name: parsed.data.name,
    parent_id: parsed.data.parentId ?? null,
  });
  if (error) {
    if (error.code === '23505') return failed('validation', values, { name: ['errors.catalog.category_taken'] });
    return dbFail(error, values);
  }
  revalidatePath(`/${str(form, 'slug')}/products`, 'layout');
  return { ...ok({}), at: Date.now() };
}

export async function setCategoryArchivedAction(_prev: FormState, form: FormData): Promise<FormState> {
  const id = uuid.safeParse(str(form, 'categoryId'));
  if (!id.success) return failed('errors.generic', {});
  const supabase = await createClient();
  const { error } = await supabase
    .from('categories')
    .update({ archived_at: str(form, 'archive') === 'true' ? new Date().toISOString() : null })
    .eq('id', id.data);
  if (error) {
    if (error.code === '23505') return failed('errors.catalog.category_taken', {});
    return dbFail(error, {});
  }
  revalidatePath(`/${str(form, 'slug')}/products`, 'layout');
  return { ...ok({}), at: Date.now() };
}

export async function saveBrandAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { name: str(form, 'name') };
  const orgId = uuid.safeParse(str(form, 'orgId'));
  if (!orgId.success) return failed('errors.generic', values);
  const parsed = brandSchema.safeParse(values);
  if (!parsed.success) return failed('validation', values, fieldErrors(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase
    .from('brands')
    .insert({ id: crypto.randomUUID(), organization_id: orgId.data, name: parsed.data.name });
  if (error) {
    if (error.code === '23505') return failed('validation', values, { name: ['errors.catalog.brand_taken'] });
    return dbFail(error, values);
  }
  revalidatePath(`/${str(form, 'slug')}/products`, 'layout');
  return { ...ok({}), at: Date.now() };
}

export async function setBrandArchivedAction(_prev: FormState, form: FormData): Promise<FormState> {
  const id = uuid.safeParse(str(form, 'brandId'));
  if (!id.success) return failed('errors.generic', {});
  const supabase = await createClient();
  const { error } = await supabase
    .from('brands')
    .update({ archived_at: str(form, 'archive') === 'true' ? new Date().toISOString() : null })
    .eq('id', id.data);
  if (error) return dbFail(error, {});
  revalidatePath(`/${str(form, 'slug')}/products`, 'layout');
  return { ...ok({}), at: Date.now() };
}

export async function saveUnitAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = { code: str(form, 'code'), name: str(form, 'name'), allowsFraction: str(form, 'allowsFraction') };
  const orgId = uuid.safeParse(str(form, 'orgId'));
  if (!orgId.success) return failed('errors.generic', values);
  const parsed = unitSchema.safeParse({ ...values, allowsFraction: values.allowsFraction === 'on' });
  if (!parsed.success) return failed('validation', values, fieldErrors(parsed.error));
  const supabase = await createClient();
  const { error } = await supabase.from('units').insert({
    id: crypto.randomUUID(),
    organization_id: orgId.data,
    code: parsed.data.code,
    name: parsed.data.name,
    allows_fraction: parsed.data.allowsFraction,
  });
  if (error) {
    if (error.code === '23505') return failed('validation', values, { code: ['errors.catalog.unit_taken'] });
    return dbFail(error, values);
  }
  revalidatePath(`/${str(form, 'slug')}/products`, 'layout');
  return { ...ok({}), at: Date.now() };
}
