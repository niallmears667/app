// The "service worker": a small helper the browser keeps running for this app.
// Online, it fetches the newest files and keeps a copy. Offline (or on a very slow
// connection), it uses the copy. It only stores the app's files, never your entries.
const CACHE = 'planner-files';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;   // leave other websites alone
  const page = e.request.mode === 'navigate';
  const name = url.origin + url.pathname;      // never store anything after ? or #
  const fresh = fetch(page ? name : e.request, { cache: 'no-cache' }).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(name, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));
  const saved = async () => {
    const hit = await caches.match(name) || (page && await caches.match('./'));
    return hit || fresh;
  };
  const slow = new Promise(done => setTimeout(done, 3000)).then(saved);
  e.respondWith(Promise.race([fresh, slow]).catch(saved));
});
