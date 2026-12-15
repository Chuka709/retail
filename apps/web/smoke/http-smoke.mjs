// Локал HTTP smoke тест (хөтөчгүй): OTP нэвтрэлт (Mailpit) → хуудсууд → бүртгэлийн RPC → самбар → ажилтны PIN.
// Шаардлага: `pnpm db:start`, `pnpm build && pnpm start -p 3100`. Ажиллуулах: `pnpm smoke` (apps/web).
// Зөвхөн ЛОКАЛ demo түлхүүр ашиглана; production руу ажиллуулахгүй.
import { createServerClient } from '@supabase/ssr';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const APP = process.env.SMOKE_APP_URL ?? 'http://localhost:3100';
if (!URL_.startsWith('http://127.0.0.1') || !KEY)
  throw new Error('Зөвхөн локал Supabase дээр, .env.local-оос түлхүүр уншина');
const jar = new Map();
const sb = createServerClient(URL_, KEY, {
  cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: (l) => {
      for (const c of l) c.value ? jar.set(c.name, c.value) : jar.delete(c.name);
    },
  },
});
const email = `smoke${Date.now()}@example.test`;
const check = (label, cond, extra = '') => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label} ${extra}`);
  if (!cond) process.exitCode = 1;
};
let r = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
check('OTP илгээсэн', !r.error, r.error?.message ?? '');
await new Promise((s) => setTimeout(s, 1500));
const list = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=to:${encodeURIComponent(email)}`)).json();
const msg = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${list.messages[0].ID}`)).json();
check('Имэйлийн гарчиг монгол', msg.Subject.startsWith('Нэвтрэх код'), msg.Subject);
const code = msg.Text.match(/\b\d{6}\b/)?.[0];
r = await sb.auth.verifyOtp({ email, token: code, type: 'email' });
check('Код баталгаажсан', !r.error, r.error?.message ?? '');
const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const get = (p) => fetch(APP + p, { headers: { cookie }, redirect: 'manual' });
// loading.tsx-тэй хуудсанд Next урсгалаар хариулдаг тул notFound() нь 200 + 404 fallback болж ирнэ.
const is404 = async (r) => r.status === 404 || (await r.text()).includes('NEXT_HTTP_ERROR_FALLBACK;404');

let res = await get('/');
check(
  'Байгууллагагүй → /onboarding/1',
  res.headers.get('location')?.endsWith('/onboarding/1'),
  res.headers.get('location'),
);
res = await get('/login');
check('Нэвтэрсэн бол /login → /', res.status === 307 && res.headers.get('location')?.endsWith('/'), String(res.status));
let html = await (await get('/onboarding/1')).text();
check('1-р алхмын маягт', html.includes('Байгууллагын үндсэн мэдээлэл') && html.includes('name="slug"'));
res = await get('/onboarding/3');
check('org-гүй 3-р алхам → 1', res.headers.get('location')?.endsWith('/onboarding/1'));

const slug = `smoke-${Date.now() % 100000}`;
const { data: avail } = await sb.rpc('check_slug_available', { p_slug: slug });
check('Slug сул', avail === true);
const { data: org, error: e1 } = await sb.rpc('create_organization', {
  p: { display_name: 'Смоук Маркет', slug, industry: 'grocery' },
});
check('Байгууллага үүссэн', !e1, e1?.message ?? '');
res = await get(`/onboarding/4?org=${slug}`);
check(
  'Алхам алгасахгүй (4 → 2)',
  res.headers.get('location')?.includes(`/onboarding/2?org=${slug}`),
  res.headers.get('location'),
);
res = await get(`/${slug}/dashboard`);
check(
  'Бүртгэл дуусаагүй бол самбар → onboarding',
  res.headers.get('location')?.includes('/onboarding/2'),
  res.headers.get('location'),
);
html = await (await get(`/onboarding/2?org=${slug}`)).text();
check('2-р алхам: «Дараа бөглөх»', html.includes('Дараа бөглөх'));
const step = (n, p) => sb.rpc('save_onboarding_step', { p_org: org.id, p_step: n, p });
let e = (await step(2, { skip: true })).error;
check('2 алгассан', !e, e?.message ?? '');
e = (await step(3, { contacts: { phone: '+97699112233' }, address: { province: 'Улаанбаатар' } })).error;
check('3 хадгалсан', !e, e?.message ?? '');
html = await (await get(`/onboarding/4?org=${slug}`)).text();
check(
  '4-р алхам: урьдчилан харалт light+dark',
  html.includes('data-theme-scope="light"') && html.includes('data-theme-scope="dark"'),
);
e = (await step(4, { branding: { primary: '#F2B705', palette: { light: { primary: 'red;}' } } } })).error;
check('Хорт палитр татгалзсан', e?.hint === 'brand.bad_palette', e?.hint ?? 'алдаагүй!');
e = (await step(4, { branding: { primary: '#F2B705', logo_light: 'other-org/x.png' } })).error;
check('Өөр байгууллагын логоны зам татгалзсан', e?.hint === 'brand.bad_logo_path', e?.hint ?? '');
const { error: up } = await sb.from('organizations').update({ slug: 'hack', status: 'active' }).eq('id', org.id);
check('slug/status-ийг шууд өөрчлөх боломжгүй', !!up, up?.code ?? 'өөрчлөгдсөн!');
// Серверийн buildPalette-тэй адил утга (вэбээс илгээх замыг дуурайв)
const { buildPalette } = await import('../src/lib/brand/palette.ts');
const pal = buildPalette('#F2B705');
e = (await step(4, { branding: { primary: '#F2B705', palette: { light: pal.light, dark: pal.dark } } })).error;
check('4 хадгалж идэвхжсэн', !e, e?.message ?? '');
check('Шар өнгийг light-д тохируулсан', pal.adjusted.light === true, pal.light.primary);
res = await get('/');
check(
  'Нэг идэвхтэй байгууллага → самбар',
  res.headers.get('location')?.endsWith(`/${slug}/dashboard`),
  res.headers.get('location'),
);
html = await (await get(`/${slug}/dashboard`)).text();
check('Самбар: «Өгөгдөл ирээгүй»', html.includes('Өгөгдөл ирээгүй'));
check('Брэнд CSS <style>', html.includes(`--brand-light-primary:${pal.light.primary}`));
check('Эхлэх алхмууд', html.includes('Эхлэх алхмууд'));
res = await get('/nonexistent-org/dashboard');
check('Гишүүн биш → 404', res.status === 404, String(res.status));

// Лого: өөрийн хавтас OK, бусдынх болон SVG татгалзана.
{
  const png = new Blob(
    [
      Uint8Array.from(
        atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
        (c) => c.charCodeAt(0),
      ),
    ],
    { type: 'image/png' },
  );
  const bucket = sb.storage.from('public-branding');
  let u = await bucket.upload(`${org.id}/logo-light-1.png`, png, { contentType: 'image/png' });
  check('Лого өөрийн хавтас руу', !u.error, u.error?.message ?? '');
  u = await bucket.upload('00000000-0000-0000-0000-000000000000/x.png', png, { contentType: 'image/png' });
  check('Өөр байгууллагын хавтас татгалзсан', !!u.error);
  u = await bucket.upload(`${org.id}/x.svg`, new Blob(['<svg/>'], { type: 'image/svg+xml' }), {
    contentType: 'image/svg+xml',
  });
  check('SVG татгалзсан', !!u.error);
}

// Нэвтрэх хуудас: Google, нууц үг, ажилтны холбоос.
html = await (await fetch(`${APP}/login`)).text();
check(
  'Нэвтрэх: Google + нууц үг + PIN холбоос',
  html.includes('Google-ээр нэвтрэх') && html.includes('name="password"') && html.includes('/login/pin'),
);

// Ажилтан (PIN): админ үүсгэнэ → ажилтан маягтаар (JS-гүй POST) нэвтэрнэ.
{
  const pin = '4827';
  const { data: st, error: se } = await sb.rpc('create_staff_member', {
    p_org: org.id,
    p: { display_name: 'Смоук Худалдагч', username: 'smoke.kassa', pin, role: 'cashier' },
  });
  check('Ажилтан үүссэн', !se && st?.username === 'smoke.kassa', se?.message ?? '');
  html = await (await get(`/${slug}/staff`)).text();
  check('Ажилтнууд хуудас', html.includes('smoke.kassa') && html.includes(`/login/pin?org=${slug}`));

  // SSR маягтын нуугдмал талбарууд ($ACTION_*) + утгууд → progressive enhancement POST.
  const pinPost = async (pinValue) => {
    const page = await fetch(`${APP}/login/pin?org=${slug}`);
    const body = await page.text();
    const form = new FormData();
    for (const m of body.matchAll(/<input type="hidden" name="(\$ACTION_[^"]+)"(?: value="([^"]*)")?/g))
      form.append(m[1], (m[2] ?? '').replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
    form.append('org', slug);
    form.append('username', 'Smoke.Kassa');
    form.append('pin', pinValue);
    return fetch(`${APP}/login/pin?org=${slug}`, {
      method: 'POST',
      body: form,
      headers: { origin: APP },
      redirect: 'manual',
    });
  };
  res = await pinPost(pin);
  const loc = res.headers.get('location') ?? '';
  const staffCookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c) => !c.endsWith('='))
    .join('; ');
  check('PIN зөв → самбар руу', loc.endsWith(`/${slug}/dashboard`), `${res.status} ${loc}`);
  check('PIN: сешн cookie', staffCookie.includes('auth-token'));
  const sget = (p) => fetch(APP + p, { headers: { cookie: staffCookie }, redirect: 'manual' });
  res = await sget(`/${slug}/dashboard`);
  check('Ажилтан самбар үзнэ', res.status === 200, String(res.status));
  res = await sget(`/${slug}/staff`);
  check('Ажилтан «Ажилтнууд» хуудсанд орохгүй', await is404(res), String(res.status));
  res = await sget('/onboarding/1');
  check('Ажилтан байгууллага бүртгэхгүй', res.headers.get('location')?.endsWith('/'), res.headers.get('location'));

  for (let i = 0; i < 4; i++) await pinPost('9182');
  html = await (await pinPost('9182')).text();
  check('5 буруу → түгжигдсэн', html.includes('түр түгжигдлээ'));
  res = await pinPost(pin);
  check('Түгжээтэй үед зөв PIN ч нэвтрэхгүй', res.status === 200, String(res.status));
  const { error: re } = await sb.rpc('reset_staff_pin', { p_membership: st.id, p_pin: '5938' });
  check('Админ PIN сольж түгжээ арилгасан', !re, re?.message ?? '');
  res = await pinPost('5938');
  check('Шинэ PIN-ээр нэвтэрсэн', res.headers.get('location')?.endsWith(`/${slug}/dashboard`), String(res.status));
}

// 1.3 Салбар, касс, бүс, эрх: админ хуудсууд → салбарын менежер (PIN) зөвхөн өөрийн салбарыг харна → түр эрх.
{
  html = await (await get(`/${slug}/branches`)).text();
  check('Салбар: хоосон төлөв', html.includes('Салбар бүртгээгүй'));
  const [b1, b2] = [crypto.randomUUID(), crypto.randomUUID()];
  let { error: be } = await sb.from('branches').insert([
    { id: b1, organization_id: org.id, code: 'S01', name: 'Төв салбар', lat: 47.918, lng: 106.917 },
    { id: b2, organization_id: org.id, code: 'S02', name: 'Зүүн салбар' },
  ]);
  check('2 салбар үүссэн', !be, be?.message ?? '');
  ({ error: be } = await sb
    .from('branches')
    .insert({ id: crypto.randomUUID(), organization_id: org.id, code: 'S09', name: 'Гадаа', lat: 40.7, lng: -74 }));
  check('Монголоос гадуурх координат татгалзсан', be?.code === '23514', be?.code ?? 'алдаагүй!');
  ({ error: be } = await sb.from('devices').insert({
    id: crypto.randomUUID(),
    organization_id: org.id,
    branch_id: b1,
    code: 'K1',
    name: '1-р касс',
  }));
  check('Касс үүссэн', !be, be?.message ?? '');
  html = await (await get(`/${slug}/branches`)).text();
  check(
    'Салбарын жагсаалт',
    html.includes('Төв салбар') && html.includes('Зүүн салбар') && html.includes('Шинэ салбар'),
  );
  html = await (await get(`/${slug}/branches/${b1}`)).text();
  check(
    'Салбарын хуудас: касс, байршил',
    html.includes('S01-K1-000001') && html.includes('name="lat"') && html.includes('47.918'),
  );
  html = await (await get(`/${slug}/branches/new`)).text();
  check('Шинэ салбар: дараагийн код S03', html.includes('value="S03"'));
  html = await (await get(`/${slug}/members`)).text();
  check('Эрх: хүмүүс', html.includes('Админ') && html.includes('Хүчинтэй эрх') && html.includes('(та)'));
  html = await (await get(`/${slug}/members/roles`)).text();
  check('Эрх: үүргүүд', html.includes('Салбарын менежер') && html.includes('Шинэ үүрэг'));
  html = await (await get(`/${slug}/members/roles/new`)).text();
  check('Шинэ үүрэг: зөвшөөрлүүд модулиар', html.includes('Үлдэгдэл') && html.includes('name="permissions"'));

  // Маягтаар (JS-гүй POST) салбар нэмэх: server action + RLS (INSERT…RETURNING-гүй зам).
  {
    const page = await (await get(`/${slug}/branches/new`)).text();
    const form = new FormData();
    for (const m of page.matchAll(/<input type="hidden" name="(\$ACTION_[^"]+)"(?: value="([^"]*)")?/g))
      form.append(m[1], (m[2] ?? '').replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
    const fields = { orgId: org.id, slug, code: 's03', name: 'Баруун салбар', kind: 'store', status: 'active' };
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('lat', '47.9');
    form.append('lng', '106.85');
    form.append('phone', '99112233');
    const r3 = await fetch(`${APP}/${slug}/branches/new`, {
      method: 'POST',
      body: form,
      headers: { cookie, origin: APP },
      redirect: 'manual',
    });
    const { data: s3 } = await sb
      .from('branches')
      .select('code, phone, lat')
      .eq('organization_id', org.id)
      .eq('code', 'S03');
    check(
      'Маягтаар салбар нэмсэн (код томсгосон, утас +976)',
      s3?.[0]?.phone === '+97699112233' && Number(s3?.[0]?.lat) === 47.9,
      `${r3.status} ${JSON.stringify(s3)}`,
    );
  }

  const { data: mgr, error: me } = await sb.rpc('create_staff_member', {
    p_org: org.id,
    p: { display_name: 'Смоук Менежер', username: 'smoke.mgr', pin: '6159', role: 'branch_manager', branch_id: b1 },
  });
  check('Салбарын менежер (S01) үүссэн', !me, me?.message ?? '');
  const login = async (username, pin) => {
    const body = await (await fetch(`${APP}/login/pin?org=${slug}`)).text();
    const form = new FormData();
    for (const m of body.matchAll(/<input type="hidden" name="(\$ACTION_[^"]+)"(?: value="([^"]*)")?/g))
      form.append(m[1], (m[2] ?? '').replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
    form.append('org', slug);
    form.append('username', username);
    form.append('pin', pin);
    const r2 = await fetch(`${APP}/login/pin?org=${slug}`, {
      method: 'POST',
      body: form,
      headers: { origin: APP },
      redirect: 'manual',
    });
    return r2.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .filter((c) => !c.endsWith('='))
      .join('; ');
  };
  const mcookie = await login('smoke.mgr', '6159');
  const mget = (p) => fetch(APP + p, { headers: { cookie: mcookie }, redirect: 'manual' });
  html = await (await mget(`/${slug}/branches`)).text();
  check('Менежер зөвхөн S01-ийг харна', html.includes('Төв салбар') && !html.includes('Зүүн салбар'));
  res = await mget(`/${slug}/branches/${b2}`);
  check('Менежер S02-ийн хуудсанд орохгүй', await is404(res), String(res.status));
  html = await (await mget(`/${slug}/branches/${b1}`)).text();
  check(
    'Менежер касс нэмж чадна, салбар засахгүй',
    html.includes('name="ebarimtPosNo"') && !html.includes('name="addressLine"'),
  );
  res = await mget(`/${slug}/members`);
  check('Менежер «Эрх» хэсэгт орохгүй', await is404(res), String(res.status));

  const { data: roles } = await sb.from('roles').select('id, code').eq('organization_id', org.id);
  const cashier = roles.find((x) => x.code === 'cashier').id;
  const admin = roles.find((x) => x.code === 'admin').id;
  let { error: ae } = await sb.rpc('assign_role', { p_org: org.id, p: { membership_id: mgr.id, role_id: admin } });
  check('PIN дансанд админ эрх өгөхгүй', ae?.hint === 'roles.staff_admin', ae?.hint ?? 'алдаагүй!');
  const until = new Date(Date.now() + 3 * 864e5).toISOString();
  const { data: temp, error: te } = await sb.rpc('assign_role', {
    p_org: org.id,
    p: { membership_id: mgr.id, role_id: cashier, branch_id: b2, valid_until: until },
  });
  check('S02-т түр эрх олгосон', !te, te?.message ?? '');
  html = await (await mget(`/${slug}/branches`)).text();
  check('Түр эрхээр S02 харагдана', html.includes('Зүүн салбар'));
  html = await (await get(`/${slug}/members/${mgr.id}`)).text();
  check('Хүний хуудас: түр эрх, цуцлах', html.includes('Түр эрх') && html.includes('Цуцлах'));
  ({ error: ae } = await sb.rpc('end_role_assignment', { p_assignment: temp.id }));
  check('Түр эрх цуцалсан', !ae, ae?.message ?? '');
  html = await (await mget(`/${slug}/branches`)).text();
  check('Цуцалсны дараа S02 алга', !html.includes('Зүүн салбар'));

  // 1.4 Каталог: хоосон төлөв → маягтаар бараа (2 хувилбар, үнэ) → хайлт (латин галиг) → салбарын үнэ → менежер зөвхөн харна.
  {
    html = await (await get(`/${slug}/products`)).text();
    check('Бараа: хоосон төлөв', html.includes('Бараа бүртгэгдээгүй байна'));
    html = await (await get(`/${slug}/products/setup`)).text();
    check('Ангилал, брэнд, нэгж хуудас', html.includes('Хэмжих нэгж') && html.includes('хайрцаг'));
    const { data: units } = await sb.from('units').select('id, code').eq('organization_id', org.id);
    const pc = units.find((u) => u.code === 'ш').id;
    const box = units.find((u) => u.code === 'хайрцаг').id;
    const catId = crypto.randomUUID();
    const { error: ce } = await sb.from('categories').insert({ id: catId, organization_id: org.id, name: 'Хувцас' });
    check('Ангилал нэмсэн', !ce, ce?.message ?? '');

    const page = await (await get(`/${slug}/products/new`)).text();
    check('Шинэ барааны маягт', page.includes('Өнгө, размер нэмэх') && page.includes('Хувцас'));
    const form = new FormData();
    for (const m of page.matchAll(/<input type="hidden" name="(\$ACTION_[^"]+)"(?: value="([^"]*)")?/g))
      form.append(m[1], (m[2] ?? '').replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
    const fields = {
      orgId: org.id,
      slug,
      canPrice: '1',
      name: 'Цамц хөвөн',
      kind: 'goods',
      categoryId: catId,
      baseUnitId: pc,
      vatType: 'standard',
      trackStock: 'on',
      variants: JSON.stringify([
        { name: 'Цагаан / M', sku: 'ts-m', barcodes: '4865000000017', price: '25,000' },
        { name: 'Цагаан / L', sku: '', barcodes: '', price: '27000' },
      ]),
      packs: JSON.stringify([{ unitId: box, factor: '12' }]),
    };
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    const r4 = await fetch(`${APP}/${slug}/products/new`, {
      method: 'POST',
      body: form,
      headers: { cookie, origin: APP },
      redirect: 'manual',
    });
    const productId = r4.headers.get('location')?.match(/products\/([0-9a-f-]{36})/)?.[1];
    check('Маягтаар бараа нэмсэн → барааны хуудас', !!productId, `${r4.status} ${r4.headers.get('location')}`);

    html = await (await get(`/${slug}/products?q=tsamts`)).text();
    check('Латин галигаар хайлт (tsamts → цамц)', html.includes('Цамц хөвөн') && html.includes('25,000₮ – 27,000₮'));
    html = await (await get(`/${slug}/products?q=4865000000017`)).text();
    check('Бар кодоор хайлт', html.includes('Цамц хөвөн'));
    html = await (await get(`/${slug}/products?q=ugui`)).text();
    check('Илэрцгүй хайлт', html.includes('Илэрц олдсонгүй'));

    // Бичих явцад хайх API: хуудсыг дахин ачаалахгүйгээр жагсаалтыг шинэчилнэ.
    res = await get(`/${slug}/products/search?q=tsamts`);
    const sj = res.status === 200 ? await res.json() : null;
    check(
      'Хайлтын API (JSON, кэшгүй)',
      sj?.items?.[0]?.name === 'Цамц хөвөн' &&
        sj.hasMore === false &&
        /no-store/.test(res.headers.get('cache-control') ?? ''),
      `${res.status} ${JSON.stringify(sj)?.slice(0, 120)}`,
    );
    res = await get(`/no-such-org-${Date.now() % 1000}/products/search?q=ab`);
    check('Хайлтын API: харьяалалгүй байгууллага → 404', res.status === 404, String(res.status));
    res = await fetch(`${APP}/${slug}/products/search?q=tsamts`, { redirect: 'manual' });
    check('Хайлтын API: нэвтрээгүй хүнд үр дүн өгөхгүй', res.status !== 200, String(res.status));

    html = await (await get(`/${slug}/products/${productId}`)).text();
    check(
      'Барааны хуудас: SKU томсгосон, салбарын үнэ, түүх',
      html.includes('TS-M') &&
        html.includes('Салбарын үнэ') &&
        html.includes('Үнийн түүх') &&
        html.includes('Төв салбар'),
    );
    check('Үнийн талбар таслалтай (25,000)', html.includes('value="25,000"'));
    const { data: vs } = await sb.from('product_variants').select('id, sku').eq('product_id', productId);
    const vm = vs.find((x) => x.sku === 'TS-M').id;
    const { error: pe } = await sb.rpc('set_variant_price', {
      p_org: org.id,
      p: { variant_id: vm, branch_id: b1, price: '23000' },
    });
    check('Салбарын тусгай үнэ тавьсан', !pe, pe?.message ?? '');
    const { data: op } = await sb.from('open_prices').select('branch_id, price').eq('variant_id', vm);
    check('Одоогийн үнэ: үндсэн + салбарын', op?.length === 2, JSON.stringify(op));

    html = await (await mget(`/${slug}/products`)).text();
    check(
      'Менежер барааг харна, нэмэх товчгүй',
      html.includes('Цамц хөвөн') && !html.includes(`href="/${slug}/products/new"`),
    );
    res = await mget(`/${slug}/products/new`);
    check('Менежер шинэ бараа нэмэх хуудсанд орохгүй', await is404(res), String(res.status));
    html = await (await mget(`/${slug}/products/${productId}`)).text();
    check(
      'Менежерт маягт идэвхгүй, хадгалах товчгүй',
      html.includes('<fieldset disabled=""') && !/>Хадгалах<\/button>/.test(html),
    );
    const { error: me2 } = await sb.rpc('search_products', { p_org: org.id, p: { q: 'tsamts' } });
    check('search_products RPC', !me2, me2?.message ?? '');
  }
}
