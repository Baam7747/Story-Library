/* Offline support: keeps a copy of the app on the phone so it opens without a connection.
   Each version is downloaded completely before it is used, and the app then runs from that copy, so files of two versions
   never mix. The app offers the update once it is ready (Update in js/app.js); otherwise it starts on the next open. Gemini requests always go to the network. */
const CACHE = 'story-library-v1.12.5';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './js/platform.js', './js/providers.js', './js/util.js', './js/diag.js', './js/store.js', './js/schema.js', './js/lib.js', './js/ui.js',
  './js/editor.js', './js/play.js', './js/progress.js', './js/plan.js', './js/phone.js', './js/tools.js', './js/memory.js', './js/wiki.js',
  './js/commands.js', './js/legacy.js', './js/queue.js', './js/usage.js', './js/bundles.js', './js/wikiui.js', './js/builder.js', './js/app.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];
/* fingerprints of this version's files, written by release.py */
const SUMS = {"./": "85f4256e4a189759", "./index.html": "85f4256e4a189759", "./manifest.webmanifest": "c078b738c6a934ad", "./js/platform.js": "5a2aa2ecba77e42f", "./js/providers.js": "3d4e892051731ad9", "./js/util.js": "2a86a13cb2d0ac12", "./js/diag.js": "a4a6720acc538adb", "./js/store.js": "be56c063a85159b5", "./js/schema.js": "c3fff3ade8a49cd7", "./js/lib.js": "4dd4e4a64d783b63", "./js/ui.js": "1ada74dda811b530", "./js/editor.js": "83da7a2bccac4ba3", "./js/play.js": "b352c83cfda9461e", "./js/progress.js": "10ad14f760785a5b", "./js/plan.js": "f1aa9129ff949638", "./js/phone.js": "0d65bd2f48832029", "./js/tools.js": "7693fe2033b76786", "./js/memory.js": "8b917e7900ff93a6", "./js/wiki.js": "129910866d36fbe3", "./js/commands.js": "3eb8fc790bbb1374", "./js/legacy.js": "481ab64570838209", "./js/queue.js": "e65994252c08a24a", "./js/usage.js": "07721d95a8180a78", "./js/bundles.js": "e04c80295b121739", "./js/wikiui.js": "2267b261865a19b0", "./js/builder.js": "0d9c942983f982b8", "./js/app.js": "3a40b37e02993051", "./icons/icon-192.png": "cc94ca4a863ebac4", "./icons/icon-512.png": "50c1b68630024879", "./icons/apple-touch-icon.png": "248938c3600e1608"};
/* GitHub's servers can hand out old files for some minutes after a release, so every file is checked. If one is still old, installing fails and is tried again later */
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const got = await Promise.all(SHELL.map(async (u) => {
      const r = await fetch(u, { cache: 'reload' }); if (!r.ok) throw new Error(u + ' ' + r.status);
      const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.clone().arrayBuffer()))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
      if (h !== SUMS[u]) throw new Error(u + ' is not the new version yet');
      return [u, r];
    }));
    const c = await caches.open(CACHE); await Promise.all(got.map(([u, r]) => c.put(u, r)));
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'use-now') self.skipWaiting(); });
const SHELL_URLS = new Set(SHELL.map((u) => new URL(u, self.location).href));
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('googleapis.com') && !url.hostname.startsWith('fonts.')) return;   // Gemini: never cached
  if (url.pathname.includes('/changes/') || url.pathname.endsWith('/sw.js')) return;                                               // Claude's change files: always fresh
  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !fonts) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    if (sameOrigin && SHELL_URLS.has(url.origin + url.pathname)) { const own = await c.match(url.origin + url.pathname); if (own) return own; }
    if (sameOrigin) {   // everything else: network first, skipping the browser's HTTP cache; the saved copy only when offline
      try {
        const r = await fetch(req, { cache: 'no-cache' });
        if (r && r.ok) c.put(req, r.clone());
        return r;
      } catch (_) {
        const hit = await c.match(req, { ignoreSearch: true });
        return hit || new Response('Offline', { status: 503, statusText: 'Offline' });
      }
    }
    const hit = await c.match(req);
    if (hit) return hit;
    const r = await fetch(req).catch(() => null);
    if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone());
    return r || new Response('Offline', { status: 503, statusText: 'Offline' });
  }));
});
