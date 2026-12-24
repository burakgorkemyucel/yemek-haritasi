// Uygulama dosyaları: önce ağ, ağ yoksa son kopya. Harita karoları saklanmaz.
const CACHE = 'uygulama-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const r = await fetch(e.request);
      if (r.ok) await cache.put(e.request, r.clone());
      return r;
    } catch { return (await cache.match(e.request)) ?? Response.error(); }
  })());
});
