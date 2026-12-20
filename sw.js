/* Offline support: keeps a copy of the app on the phone so it opens without a connection.
   App files are served from the copy at once and refreshed in the background, so an update
   shows up the next time the app is opened. Gemini requests always go to the network. */
const CACHE = 'story-library-v1.9.3-b';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './js/platform.js', './js/util.js', './js/diag.js', './js/store.js', './js/schema.js', './js/lib.js', './js/ui.js',
  './js/editor.js', './js/play.js', './js/progress.js', './js/tools.js', './js/memory.js', './js/wiki.js',
  './js/commands.js', './js/legacy.js', './js/queue.js', './js/bundles.js', './js/wikiui.js', './js/app.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('googleapis.com') && !url.hostname.startsWith('fonts.')) return;   // Gemini: never cached
  if (url.pathname.includes('/changes/')) return;                                               // Claude's change files: always fresh
  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !fonts) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(req, { ignoreSearch: sameOrigin });
    const net = fetch(req).then((r) => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const r = await net;
    return r || new Response('Offline', { status: 503, statusText: 'Offline' });
  }));
});
