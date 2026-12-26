// Ачааллын тестийн өгөгдөл (зөвхөн ЛОКАЛ Supabase): эзэмшигч, салбар S01, N касс (ээлж нээлттэй),
// бараа (үлдэгдэлтэй), гадны POS-ын API түлхүүр. Үр дүнг load/.fixture.json-д бичнэ (git-д орохгүй).
//   node apps/web/load/seed.mjs            (env: NEXT_PUBLIC_SUPABASE_URL, …_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY)
import { writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';
const SECRET = process.env.SUPABASE_SECRET_KEY ?? '';
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3100';
const DEVICES = Number(process.env.DEVICES ?? 20);
const STOCK = Number(process.env.STOCK ?? 100000);

if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(URL_) || !PUBLISHABLE || !SECRET) {
  throw new Error('Зөвхөн локал Supabase: NEXT_PUBLIC_SUPABASE_URL, …_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY');
}
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SECRET, opts);
const ok = async (q) => {
  const r = await q;
  if (r.error) throw r.error;
  return r.data;
};

const stamp = Date.now();
const email = `load-${stamp}@example.test`;
const password = `Load-${crypto.randomUUID()}`;
await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
const user = createClient(URL_, PUBLISHABLE, opts);
const { session } = await ok(user.auth.signInWithPassword({ email, password }));

const org = await ok(
  user.rpc('create_organization', {
    p: { display_name: 'Ачааллын тест', slug: `load-${stamp % 1e6}`, industry: 'grocery' },
  }),
);
const orgId = org.id;
// Ачааллын тестэд үлдэгдлээр хориглохгүй; API-ийн хязгаар өндөр (хязгаарыг тусад нь шалгана)
await ok(
  admin
    .from('organizations')
    .update({
      status: 'active',
      onboarding_step: 5,
      settings: { negative_stock: 'allow_flag', api_rate_per_minute: 100000 },
    })
    .eq('id', orgId),
);
const [branch] = await ok(
  admin.from('branches').insert({ organization_id: orgId, code: 'S01', name: 'Төв' }).select('id'),
);
const devices = await ok(
  admin
    .from('devices')
    .insert(
      Array.from({ length: DEVICES }, (_, i) => ({
        organization_id: orgId,
        branch_id: branch.id,
        code: `K${i + 1}`,
        name: `Касс ${i + 1}`,
      })),
    )
    .select('id'),
);
const [unit] = await ok(admin.from('units').select('id').eq('organization_id', orgId).eq('code', 'ш'));
const [product] = await ok(
  admin.from('products').insert({ organization_id: orgId, name: 'Цай 100г', base_unit_id: unit.id }).select('id'),
);
const [variant] = await ok(
  admin
    .from('product_variants')
    .insert({ organization_id: orgId, product_id: product.id, sku: 'TEA-100', is_default: true })
    .select('id'),
);
await ok(admin.from('barcodes').insert({ organization_id: orgId, variant_id: variant.id, barcode: '8650000000123' }));
await ok(admin.from('variant_prices').insert({ organization_id: orgId, variant_id: variant.id, price: 10000 }));
await ok(
  admin
    .from('stock_balances')
    .insert({ organization_id: orgId, branch_id: branch.id, variant_id: variant.id, qty: STOCK }),
);

const shifts = [];
for (const d of devices) {
  const s = await ok(user.rpc('pos_open_shift', { p_device: d.id, p_opening_cash: 0 }));
  shifts.push(s.id);
}
const key = await ok(user.rpc('create_api_key', { p_org: orgId, p: { name: 'Ачааллын тест' } }));

const fixture = {
  url: URL_,
  publishable: PUBLISHABLE,
  token: session.access_token,
  site: SITE,
  orgId,
  branchId: branch.id,
  variantId: variant.id,
  shifts,
  apiKey: key.key,
  stock: STOCK,
};
writeFileSync(new URL('./.fixture.json', import.meta.url), JSON.stringify(fixture, null, 2));
console.log(`fixture: ${DEVICES} касс, үлдэгдэл ${STOCK}, байгууллага ${orgId}`);
