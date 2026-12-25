import { expect, test } from '@playwright/test';
import { seedStore } from './support';

test('нэвтрэх хуудас нээгдэнэ', async ({ request }) => {
  const res = await request.get('/login');
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain('Нэвтрэх');
});

test('нэвтрээгүй бол байгууллагын хуудас /login руу шилжинэ', async ({ request }) => {
  const res = await request.get('/any-org/pos', { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers().location).toContain('/login?next=%2Fany-org%2Fpos');
});

test('нэвтэрсэн эзэмшигч самбар, касс, интеграци, тохиргоог нээнэ; гишүүн биш 404', async ({ request }) => {
  const s = await seedStore('auth');
  const headers = { cookie: s.cookie() };
  for (const path of ['dashboard', 'pos', 'integrations', 'settings']) {
    const res = await request.get(`/${s.slug}/${path}`, { headers });
    expect(res.status(), path).toBe(200);
  }
  const other = await seedStore('other');
  const res = await request.get(`/${s.slug}/dashboard`, { headers: { cookie: other.cookie() } });
  const body = await res.text();
  expect(res.status() === 404 || body.includes('NEXT_HTTP_ERROR_FALLBACK;404')).toBe(true);
});
