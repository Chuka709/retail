'use server';
import 'server-only';
import { fail, type Result } from '@retail/shared/result';
import { fieldErrorsOf, step1Basics, step2Legal, step3Contacts, step4Brand } from '@retail/shared/schemas/organization';
import { isValidSlug } from '@retail/shared/slug';
import { redirect } from 'next/navigation';
import { buildPalette } from '@/lib/brand/palette';
import { errorKey } from '@/lib/errors';
import { createClient } from '@/lib/supabase/server';

/** Алдаатай үед илгээсэн утгыг буцааж өгнө: React 19 маягтыг action-ий дараа цэвэрлэдэг. */
export type StepState = (Result<null> & { values?: Record<string, string>; at?: number }) | null;

function entries(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') out[k] = v;
  return out;
}

function failWith(form: FormData, code: string, fieldErrors?: Record<string, string[]>): StepState {
  return { ...fail(code, fieldErrors), values: entries(form), at: Date.now() };
}

function rpcFail(form: FormData, error: { hint?: string | null; code?: string | null }): StepState {
  return failWith(form, `errors.${errorKey(error)}`);
}

/** Бичих зуур URL нэр сул эсэх. */
export async function checkSlugAction(slug: string): Promise<boolean> {
  if (!isValidSlug(slug)) return false;
  const supabase = await createClient();
  const { data } = await supabase.rpc('check_slug_available', { p_slug: slug });
  return data === true;
}

/** 1-р алхам: шинэ байгууллага, эсвэл буцаж ирээд засах (slug өөрчлөгдөхгүй). */
export async function saveBasicsAction(_prev: StepState, form: FormData): Promise<StepState> {
  const orgId = form.get('orgId');
  const parsed = step1Basics.safeParse(entries(form));
  if (!parsed.success) return failWith(form, 'validation', fieldErrorsOf(parsed.error));
  const v = parsed.data;
  const supabase = await createClient();

  if (typeof orgId === 'string' && orgId) {
    const { error } = await supabase.rpc('save_onboarding_step', {
      p_org: orgId,
      p_step: 1,
      p: { display_name: v.displayName, industry: v.industry, description: v.description, founded_year: v.foundedYear },
    });
    if (error) return rpcFail(form, error);
    redirect(`/onboarding/2?org=${encodeURIComponent(v.slug)}`);
  }

  const { data, error } = await supabase.rpc('create_organization', {
    p: {
      display_name: v.displayName,
      slug: v.slug,
      industry: v.industry,
      description: v.description,
      founded_year: v.foundedYear,
    },
  });
  if (error) {
    return error.hint === 'org.slug_taken' || error.code === '23505'
      ? failWith(form, 'validation', { slug: ['errors.org.slug_taken'] })
      : rpcFail(form, error);
  }
  const slug = (data as { slug: string }).slug;
  redirect(`/onboarding/2?org=${encodeURIComponent(slug)}`);
}

async function saveStep(form: FormData, step: 2 | 3 | 4, payload: Record<string, unknown>): Promise<StepState> {
  const { orgId, slug } = ids(form);
  const supabase = await createClient();
  const { error } = await supabase.rpc('save_onboarding_step', { p_org: orgId, p_step: step, p: payload });
  if (error) return rpcFail(form, error);
  if (!slug) redirect('/');
  redirect(step === 4 ? `/${slug}/dashboard` : `/onboarding/${step + 1}?org=${encodeURIComponent(slug)}`);
}

function ids(form: FormData) {
  const slug = String(form.get('slug') ?? '');
  // slug нь redirect-д орно: зөвхөн шалгасан утга (нээлттэй redirect-ээс хамгаална).
  return { orgId: String(form.get('orgId') ?? ''), slug: isValidSlug(slug) ? slug : '' };
}

export async function saveLegalAction(_prev: StepState, form: FormData): Promise<StepState> {
  const raw = entries(form);
  const parsed = step2Legal.safeParse({
    ...raw,
    skip: raw.skip === 'true',
    isVatPayer: raw.isVatPayer === 'on',
    isCityTaxPayer: raw.isCityTaxPayer === 'on',
  });
  if (!parsed.success) return failWith(form, 'validation', fieldErrorsOf(parsed.error));
  const v = parsed.data;
  return saveStep(
    form,
    2,
    v.skip
      ? { skip: true }
      : {
          legal_name: v.legalName,
          registry_no: v.registryNo,
          is_vat_payer: v.isVatPayer,
          is_city_tax_payer: v.isCityTaxPayer,
        },
  );
}

export async function saveContactsAction(_prev: StepState, form: FormData): Promise<StepState> {
  const raw = entries(form);
  const parsed = step3Contacts.safeParse({
    email: raw.email,
    phone: raw.phone,
    website: raw.website,
    contactPersonName: raw.contactPersonName,
    address: {
      province: raw['address.province'],
      district: raw['address.district'],
      khoroo: raw['address.khoroo'],
      line: raw['address.line'],
    },
  });
  if (!parsed.success) return failWith(form, 'validation', fieldErrorsOf(parsed.error));
  const v = parsed.data;
  return saveStep(form, 3, {
    contacts: {
      email: v.email,
      phone: v.phone,
      website: v.website,
      contact_person: v.contactPersonName ? { name: v.contactPersonName } : undefined,
    },
    address: v.address,
  });
}

export async function saveBrandAction(_prev: StepState, form: FormData): Promise<StepState> {
  const raw = entries(form);
  const parsed = step4Brand.safeParse({
    primary: raw.primary,
    secondary: raw.secondary,
    logoLight: raw.logoLight || undefined,
    logoDark: raw.logoDark || undefined,
    receiptFooter: raw.receiptFooter,
  });
  if (!parsed.success) return failWith(form, 'validation', fieldErrorsOf(parsed.error));
  const v = parsed.data;
  // Палитрыг серверт нэг удаа тооцоолж хадгална (04 §5.3).
  const palette = buildPalette(v.primary);
  return saveStep(form, 4, {
    branding: {
      primary: v.primary.toUpperCase(),
      secondary: v.secondary?.toUpperCase(),
      logo_light: v.logoLight,
      logo_dark: v.logoDark,
      receipt_footer: v.receiptFooter,
      palette: { light: palette.light, dark: palette.dark, adjusted: palette.adjusted },
    },
  });
}
