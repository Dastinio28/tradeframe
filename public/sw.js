/* Tradeframe service worker.
 *
 * Deliberately small. It does exactly two things and leaves everything else to
 * the network, so it can never serve stale data or get in the way of sign-in:
 *
 *   1. Pinned, versioned libraries (Firebase SDK 10.12.2, Chart.js 4.4.1, served from /vendor/) are
 *      cached forever — their URLs never change content — so the app can start
 *      without a connection.
 *   2. Page navigations on this origin are network-first: you always get the
 *      live app when online, and the last good copy when you are not.
 *
 * Firestore, Auth, fonts and every other request are not intercepted at all.
 * Bump VERSION to invalidate every cache.
 *
 * NOTE — the fetches made HERE are governed by the CSP of /sw.js itself (see
 * firebase.json), not by the page's. That file must allow connect-src to the
 * pinned hosts above, or every cached library fails to load and the app never
 * starts (this broke sign-in once, on 2026-09-21).
 */
const VERSION = 'tf-sw-v3';
const SHELL = VERSION + '-shell';
const LIBS = VERSION + '-libs';
const PINNED = [
  'https://www.gstatic.com/firebasejs/',
  self.location.origin + '/vendor/',
];

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (!key.startsWith(VERSION)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function cacheFirst(request) {
  const cache = await caches.open(LIBS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  // Only real, readable responses: an opaque one cannot be checked.
  if (res.ok && res.type !== 'opaque') cache.put(request, res.clone());
  return res;
}

async function networkFirst(request) {
  const url = new URL(request.url);
  const key = new Request(url.origin + url.pathname);   // ignore ?source=pwa, ?ref=…
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    if (res.ok && !res.redirected && res.type === 'basic') cache.put(key, res.clone());
    return res;
  } catch (err) {
    const saved = (await cache.match(key)) || (await cache.match(new Request(url.origin + '/app.html')));
    if (saved) return saved;
    return new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Offline — Tradeframe</title><body style="margin:0;background:#0d0f15;color:#e6e8ee;font:16px system-ui;' +
      'display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px"><div><h1 style="font-size:20px">' +
      "You're offline</h1><p style=\"color:#8b90a0\">Tradeframe needs a connection the first time it opens. " +
      'Reconnect and try again.</p><button onclick="location.reload()" style="margin-top:8px;padding:10px 18px;' +
      'border-radius:10px;border:1px solid #5eead4;background:none;color:#5eead4;font:inherit;cursor:pointer">Retry</button></div>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (PINNED.some((p) => req.url.startsWith(p))) {
    event.respondWith(cacheFirst(req));
    return;
  }
  if (req.mode === 'navigate' && new URL(req.url).origin === self.location.origin) {
    event.respondWith(networkFirst(req));
  }
});
