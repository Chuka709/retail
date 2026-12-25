import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Зөвхөн локал Supabase руу (production руу хэзээ ч ажиллуулахгүй). */
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
const SECRET = process.env.SUPABASE_SECRET_KEY ?? '';
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(URL_) || !PUBLISHABLE || !SECRET) {
  throw new Error('E2E зөвхөн локал Supabase дээр: NEXT_PUBLIC_SUPABASE_URL, …_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY');
}

export const admin: SupabaseClient = createClient(URL_, SECRET, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Хөтөч шиг cookie-тай хэрэглэгчийн сешн: RPC нь хэрэглэгчийн JWT-ээр, хуудас cookie-гоор. */
export async function signedInUser(tag: string) {
  const email = `e2e-${tag}-${Date.now()}@example.test`;
  const password = `E2e-${crypto.randomUUID()}`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const jar = new Map<string, string>();
  const sb = createServerClient(URL_, PUBLISHABLE, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const c of list) c.value ? jar.set(c.name, c.value) : jar.delete(c.name);
      },
    },
  });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  return { sb, cookie, userId: created.data.user.id };
}

/** Тест байгууллага: эзэмшигч + салбар S01, касс K1, бараа (бар код, үнэ 10,000₮), худалдагчийн үүрэг. */
export async function seedStore(tag: string) {
  const user = await signedInUser(tag);
  const slug = `e2e-${tag}-${Date.now() % 1_000_000}`;
  const { data: org, error } = await user.sb.rpc('create_organization', {
    p: { display_name: `E2E ${tag}`, slug, industry: 'grocery' },
  });
  if (error) throw error;
  const orgId = (org as { id: string }).id;
  await must(admin.from('organizations').update({ status: 'active', onboarding_step: 5 }).eq('id', orgId));

  const branch = await one(
    admin.from('branches').insert({ organization_id: orgId, code: 'S01', name: 'Төв' }).select('id'),
  );
  const device = await one(
    admin
      .from('devices')
      .insert({ organization_id: orgId, branch_id: branch.id, code: 'K1', name: 'Касс 1' })
      .select('id'),
  );
  // Байгууллага үүсэхэд суурь нэгжүүд (ш, кг…) хуулагдана
  const unit = await one(admin.from('units').select('id').eq('organization_id', orgId).eq('code', 'ш'));
  const product = await one(
    admin.from('products').insert({ organization_id: orgId, name: 'Цай 100г', base_unit_id: unit.id }).select('id'),
  );
  const variant = await one(
    admin
      .from('product_variants')
      .insert({ organization_id: orgId, product_id: product.id, sku: 'TEA-100', is_default: true })
      .select('id'),
  );
  await must(
    admin.from('barcodes').insert({ organization_id: orgId, variant_id: variant.id, barcode: '8650000000123' }),
  );
  await must(admin.from('variant_prices').insert({ organization_id: orgId, variant_id: variant.id, price: 10000 }));

  // Админ касс хийдэггүй (үүргийн хуваарилалт): эзэмшигчид салбарт худалдагчийн үүрэг өгнө.
  const member = await one(
    admin.from('memberships').select('id').eq('organization_id', orgId).eq('user_id', user.userId),
  );
  const cashier = await one(
    admin.from('roles').select('id').eq('organization_id', orgId).eq('code', 'cashier').limit(1),
  );
  await must(
    admin.from('role_assignments').insert({
      organization_id: orgId,
      membership_id: member.id,
      role_id: cashier.id,
      branch_id: branch.id,
    }),
  );
  return { ...user, slug, orgId, branchId: branch.id, deviceId: device.id, variantId: variant.id };
}

async function must<T extends { error: unknown }>(q: PromiseLike<T>): Promise<T> {
  const r = await q;
  if (r.error) throw r.error;
  return r;
}

async function one(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<{ id: string }> {
  const r = await q;
  if (r.error) throw r.error;
  const rows = (Array.isArray(r.data) ? r.data : [r.data]) as { id: string }[];
  const row = rows[0];
  if (!row) throw new Error('мөр олдсонгүй');
  return row;
}
