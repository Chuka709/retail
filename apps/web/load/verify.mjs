// Ачааллын тестийн дараа: үлдэгдэл = эхний үлдэгдэл − зарагдсан тоо (зэрэг кассаас ч зөрөхгүй, 03 §10).
//   node apps/web/load/verify.mjs
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const f = JSON.parse(readFileSync(new URL('./.fixture.json', import.meta.url), 'utf8'));
const SECRET = process.env.SUPABASE_SECRET_KEY ?? '';
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(f.url) || !SECRET) throw new Error('Зөвхөн локал Supabase');
const admin = createClient(f.url, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: bal, error: e1 } = await admin
  .from('stock_balances')
  .select('qty')
  .eq('branch_id', f.branchId)
  .eq('variant_id', f.variantId)
  .single();
if (e1) throw e1;
const { count: receipts, error: e2 } = await admin
  .from('sales')
  .select('id', { count: 'exact', head: true })
  .eq('organization_id', f.orgId);
if (e2) throw e2;
// Борлуулалт бүр 1 ширхэг (k6 скриптүүд), буцаалт байхгүй
const expected = f.stock - (receipts ?? 0);
const actual = Number(bal.qty);
console.log(`баримт: ${receipts}, үлдэгдэл: ${actual}, хүлээгдэж буй: ${expected}`);
if (actual !== expected) {
  console.error('ЗӨРҮҮ: үлдэгдэл зарагдсан тоотой таарахгүй байна');
  process.exit(1);
}
console.log('OK: үлдэгдэл зөрөөгүй');
