/* Red Dot service worker: lets the app open without a connection.
 * - the page ("/"): network first (so updates arrive at once), the last copy when offline
 * - /_next/static and /icons: files with a content hash, so cache first
 * - /api and /__ (sign-in pages): never touched
 */
const PAGES = 'reddot-pages-v1';
const STATIC = 'reddot-static-v1';
const KEEP = 200; // newest static files kept

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(PAGES).then((c) => c.add(new Request('/', { cache: 'reload' }))).catch(() => {}).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== PAGES && k !== STATIC) await caches.delete(k);
      await self.clients.claim();
    })(),
  );
});

const isStatic = (u) => u.pathname.startsWith('/_next/static/') || u.pathname.startsWith('/icons/');

async function trim(cache) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) await cache.delete(k);
}

async function page(req) {
  const cache = await caches.open(PAGES);
  const net = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic' && new URL(req.url).pathname === '/') cache.put('/', res.clone());
    return res;
  });
  const slow = new Promise((_, no) => setTimeout(no, 4000));
  try {
    return await Promise.race([net, slow]);
  } catch {
    // offline or very slow: the last copy, otherwise whatever the network still brings
    return (await cache.match('/')) || net;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') {
    await cache.put(req, res.clone());
    trim(cache);
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/')) return;
  if (req.mode === 'navigate') return void e.respondWith(page(req));
  if (isStatic(url)) e.respondWith(cacheFirst(req));
});

// the page tells the worker which files it has already loaded, so they are there offline too
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'precache' || !Array.isArray(e.data.urls)) return;
  e.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC);
      for (const u of e.data.urls.slice(0, 120)) {
        try {
          const url = new URL(u);
          if (url.origin !== self.location.origin || !isStatic(url) || (await cache.match(u))) continue;
          const res = await fetch(u);
          if (res.ok && res.type === 'basic') await cache.put(u, res);
        } catch {
          /* skip */
        }
      }
    })(),
  );
});
