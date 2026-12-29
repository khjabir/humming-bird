/* Offline support. The studio is saved on the first visit; each sound is saved the first time it is used. */
const APP = 'hb-app-5', SOUNDS = 'hb-sounds-1';
const CORE = ['studio/', 'studio/studio.css', 'studio/js/app.js', 'studio/js/arrange.js', 'studio/js/db.js', 'studio/js/engine.js', 'studio/js/panels.js', 'studio/js/player.js', 'studio/js/record.js', 'studio/js/recorder.js', 'studio/js/share.js', 'studio/js/song.js', 'studio/js/tap-worklet.js', 'studio/js/timeline.js', 'studio/js/ui.js', 'shared/base.css', 'shared/bird.js', 'shared/catalog.js', 'engine/engine.js', 'engine/club.js', 'vendor/lame.min.js', 'engine/worker.js', 'fonts/anek-latin.woff2', 'brand/icon.svg', 'brand/favicon.svg', 'manifest.webmanifest', 'sounds/violin.hum'];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== APP && k !== SOUNDS).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range')) return; const sound = /\/(sounds|demo)\//.test(u.pathname);
  if (sound) { e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => { if (r.status === 200) { const copy = r.clone(); caches.open(SOUNDS).then(c => c.put(u.pathname, copy)).catch(() => {}); } return r; }))); return; }
  // everything else: newest first, saved copy when there is no connection
  e.respondWith(fetch(e.request).then(r => { if (r.status === 200 && r.type === 'basic') { const copy = r.clone(); caches.open(APP).then(c => c.put(u.pathname, copy)).catch(() => {}); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit || caches.match(u.pathname.replace(/index\.html$/, '')) || Response.error())));
});
