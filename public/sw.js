// Fresh files when the wifi is good, the saved copy when it isn't.
const CACHE = 'tabo-1';
const FILES = ['./', 'style.css', 'app.js', 'engine.js', 'cards.js', 'sfx.js', 'art.js', 'config.js', 'qr.js',
  'manifest.webmanifest', 'fonts/bagel.woff2', 'fonts/onest.woff2', 'icons/icon-192.png'];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  const saved = () => caches.match(key, { ignoreSearch: true });
  e.respondWith((async () => {
    const net = fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
      return r;
    });
    net.catch(() => {});
    const slow = new Promise((ok) => setTimeout(ok, 2500));
    try { return (await Promise.race([net, slow])) || (await saved()) || (await net); }
    catch { return (await saved()) || Response.error(); }
  })());
});
