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
  check('Ажилтан «Ажилтнууд» хуудсанд орохгүй', res.status === 404, String(res.status));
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
