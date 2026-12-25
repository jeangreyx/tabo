// Saves one complete copy of the game so it opens instantly and works offline.
// deploy.sh changes this name on every release, which is what makes phones update.
const CACHE = 'tabo-12795efa78';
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
  const fresh = () => fetch(e.request);
  if (url.pathname.endsWith('/config.js')) { // the room server's address: newest wins, saved copy when offline
    return e.respondWith(fresh().then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('config.js', copy)); }
      return r;
    }).catch(() => caches.match('config.js')));
  }
  // Everything else comes from one saved set, so old and new files can never be mixed.
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then((r) => r || fresh()));
});
