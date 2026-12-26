// Офлайн касс (docs/04 §9). Зөвхөн POS хуудас (/{байгууллага}/pos) ба түүний статик файлыг кэшлэнэ.
// Удирдлагын бусад хуудас, API, Supabase-ийн хүсэлтэд огт хүрэхгүй (зориуд).
const VERSION = 'pos-v1';
const STATIC = `${VERSION}-static`;
const PAGES = `${VERSION}-pages`;
const POS_PATH = /^\/[^/]+\/pos\/?$/;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (!key.startsWith(VERSION)) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

async function cachePage(path) {
  const res = await fetch(path, { credentials: 'same-origin', redirect: 'manual' });
  // Нэвтрээгүй бол /login руу шилжүүлдэг — тийм хариуг кэшлэхгүй
  if (res.ok && res.type === 'basic') await (await caches.open(PAGES)).put(path, res);
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'cache-pos' && typeof data.page === 'string' && POS_PATH.test(data.page)) {
    const assets = (Array.isArray(data.assets) ? data.assets : []).filter((u) => {
      try {
        const url = new URL(u);
        return url.origin === self.location.origin && url.pathname.startsWith('/_next/static/');
      } catch {
        return false;
      }
    });
    event.waitUntil(
      Promise.allSettled([
        cachePage(data.page),
        caches.open(STATIC).then((c) => Promise.allSettled(assets.map((u) => c.add(u)))),
      ]),
    );
  }
  if (data.type === 'clear') {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Next.js-ийн статик файл: нэр нь hash-тай, өөрчлөгдөхгүй → кэш эхлээд
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // POS хуудас: сүлжээ эхлээд, тасарвал кэшлэсэн хувилбар
  if (req.mode === 'navigate' && POS_PATH.test(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(PAGES).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(() => caches.match(url.pathname).then((hit) => hit || Response.error())),
    );
  }
});
