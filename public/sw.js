/*
 * TripMate offline.
 *
 * Plain JavaScript, served as a file rather than built: a service worker has
 * to be fetched from a stable path at the origin root to control the whole
 * site, and it has no imports worth a build step.
 *
 * What it is for: opening a downloaded trip after the tab has been closed, or
 * Safari has been quit, with no network. Serving a page only while the old one
 * is still on screen is not offline support; that is just a page that has not
 * been thrown away yet.
 *
 * Caches are named per account. A document cached for one person is a
 * server-rendered page containing their trip, so another account signing in on
 * the same phone must not be served it — and the only way to be sure of that
 * is for the cache it would have to come from to be one this worker will not
 * open.
 */

const VERSION = 'v1';
const META = `tripmate:meta:${VERSION}`;
const ACTIVE_ACCOUNT = '/__tripmate/active-account';

const accountCacheName = (accountId) => `tripmate:${accountId}:${VERSION}`;

self.addEventListener('install', (event) => {
  // Nothing to precache: what matters is this trip, and the page asks for that
  // explicitly when somebody presses the button.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        // Anything from an older version of this worker; an account's own
        // cache is only ever dropped when that account signs out.
        if (name.startsWith('tripmate:') && !name.endsWith(`:${VERSION}`)) {
          await caches.delete(name);
        }
      }
      await self.clients.claim();
    })(),
  );
});

/** Which account this device is currently signed in as, or null. */
async function activeAccount() {
  const meta = await caches.open(META);
  const response = await meta.match(ACTIVE_ACCOUNT);
  if (!response) return null;
  try {
    return (await response.text()) || null;
  } catch {
    return null;
  }
}

async function activeCache() {
  const accountId = await activeAccount();
  return accountId ? caches.open(accountCacheName(accountId)) : null;
}

const OFFLINE_PAGE = `<!doctype html>
<html lang="th"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ออฟไลน์ · TripMate</title>
<style>
  body { margin:0; min-height:100dvh; display:grid; place-items:center;
         background:#f5f7fa; color:#0f2540; padding:24px;
         font-family: ui-sans-serif, system-ui, "Segoe UI", sans-serif; }
  main { max-width:22rem; text-align:center }
  h1 { font-size:1.125rem; margin:0 0 .5rem }
  p { font-size:.875rem; line-height:1.6; color:#33507a; margin:0 0 1rem }
  button { min-height:44px; padding:0 20px; border:0; border-radius:10px;
           background:#6750c4; color:#fff; font-size:.875rem; font-weight:600 }
</style></head>
<body><main>
  <h1>ยังไม่ได้เก็บหน้านี้ไว้ใช้ออฟไลน์</h1>
  <p>ตอนนี้ไม่มีอินเทอร์เน็ต และหน้านี้ยังไม่ถูกดาวน์โหลดไว้
     เปิดทริปตอนมีเน็ตแล้วกด “เก็บทริปไว้ใช้ออฟไลน์” เพื่อใช้งานได้โดยไม่ต้องต่อเน็ต</p>
  <button onclick="location.reload()">ลองใหม่</button>
</main></body></html>`;

function offlineResponse() {
  return new Response(OFFLINE_PAGE, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Next fetches these to navigate without a reload. Offline they cannot be
  // answered, and a cached one would be the wrong trip's data; letting it fail
  // makes Next fall back to a real navigation, which this worker can serve.
  if (url.searchParams.has('_rsc')) return;

  // Build output is hashed, so a hit is always the right file and a miss is
  // always worth a fetch.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      (async () => {
        const cache = await activeCache();
        const hit = cache ? await cache.match(request) : null;
        if (hit) return hit;
        const response = await fetch(request);
        if (cache && response.ok) cache.put(request, response.clone());
        return response;
      })(),
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await activeCache();
        try {
          const response = await fetch(request);
          // Keep the newest copy of anything already kept for offline, so a
          // downloaded trip does not go stale just by being visited online.
          if (cache && response.ok && (await cache.match(request))) {
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          if (cache) {
            const hit =
              (await cache.match(request)) ??
              (await cache.match(request, { ignoreSearch: true }));
            if (hit) return hit;
          }
          return offlineResponse();
        }
      })(),
    );
  }
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  const reply = (value) => event.ports[0]?.postMessage(value);

  if (data.type === 'use-account') {
    event.waitUntil(
      (async () => {
        const meta = await caches.open(META);
        await meta.put(ACTIVE_ACCOUNT, new Response(String(data.accountId ?? '')));
        reply({ ok: true });
      })(),
    );
    return;
  }

  if (data.type === 'cache-urls') {
    event.waitUntil(
      (async () => {
        const cache = await activeCache();
        if (!cache) {
          reply({ ok: false, error: 'no-account' });
          return;
        }
        const failed = [];
        for (const url of data.urls ?? []) {
          try {
            // `cache.add` would abandon the whole batch for one bad URL; a
            // chunk that 404s after a deploy must not stop the trip itself
            // being kept.
            const response = await fetch(url, { credentials: 'same-origin' });
            if (response.ok) await cache.put(url, response.clone());
            else failed.push(url);
          } catch {
            failed.push(url);
          }
        }
        reply({ ok: failed.length === 0, failed });
      })(),
    );
    return;
  }

  if (data.type === 'cached-urls') {
    event.waitUntil(
      (async () => {
        const cache = await activeCache();
        if (!cache) {
          reply({ cached: [] });
          return;
        }
        const cached = [];
        for (const url of data.urls ?? []) {
          if (await cache.match(url)) cached.push(url);
        }
        reply({ cached });
      })(),
    );
    return;
  }

  if (data.type === 'forget-account') {
    event.waitUntil(
      (async () => {
        await caches.delete(accountCacheName(data.accountId));
        const meta = await caches.open(META);
        await meta.delete(ACTIVE_ACCOUNT);
        reply({ ok: true });
      })(),
    );
  }
});
