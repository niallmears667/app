// The "service worker": a small helper the browser keeps running for this app, so it opens offline.
// It keeps one complete copy of the app and always uses that copy, so old and new files never mix.
// When there's a new version, it downloads all of it, checks it, and only then switches over.
// It only stores the app's files, never your entries.
const VERSION = 'v3.05';       // must match app.js, index.html, style.css, theme.js, sync.js, workout.js, muscles.js, runs.js, calendar.js, reminders.js and check.js
const CACHE = 'planner-' + VERSION;
const MARKED = ['index.html', 'style.css', 'theme.js', 'app.js', 'sync.js', 'workout.js', 'muscles.js', 'runs.js', 'calendar.js', 'reminders.js', 'check.js'];
const FILES = [...MARKED, 'manifest.webmanifest', 'figure.bin', 'fonts/barlow-condensed-700.woff2',
  'firebase/firebase-app.js', 'firebase/firebase-auth.js', 'firebase/firebase-firestore.js',
  'icons/ring-180.png', 'icons/ring-192.png', 'icons/ring-512.png'];
const HOME = new URL('./', location).href, KNOWN = new Set(FILES.map(f => new URL(f, location).href));

self.addEventListener('install', e => e.waitUntil((async () => {
  const got = await Promise.all(FILES.map(async f => {
    const r = await fetch(f, { cache: 'reload' });
    if (!r.ok) throw new Error(f + ' is missing');
    // Just after an upload, the website can briefly serve a mix. If so, stop: the browser tries again later
    if (MARKED.includes(f) && !(await r.clone().text()).includes(VERSION)) throw new Error(f + ' is still the old version');
    return [f, r];
  }));
  const c = await caches.open(CACHE);
  for (const [f, r] of got) { if (f === 'index.html') await c.put('./', r.clone()); await c.put(f, r); }
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  // Remove copies of older versions. Your entries are stored separately and aren't touched
  for (const name of await caches.keys()) if (name.startsWith('planner-') && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url), name = url.origin + url.pathname, page = e.request.mode === 'navigate';
  if (e.request.method !== 'GET' || !(KNOWN.has(name) || name === HOME)) return;      // everything else goes straight to the internet
  e.respondWith((async () => await (await caches.open(CACHE)).match(page ? HOME : name) || fetch(e.request))());
});

// Reminders: your Cloudflare Worker sends these, even while the planner is closed
self.addEventListener('push', e => {
  if (e.notification) return;                 // newer iPhones already know what to show
  let n = {}; try { n = e.data.json().notification || {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(n.title || 'Planner reminder', { body: n.body || '', tag: n.tag, icon: 'icons/ring-192.png' }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.startsWith(HOME));
    return open ? open.focus() : self.clients.openWindow(HOME + '#today');
  })());
});
