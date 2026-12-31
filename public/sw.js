/* Offline support. The studio is saved on the first visit; each sound is saved the first time it is used. */
const APP = 'hb-app-10', SOUNDS = 'hb-sounds-1';
const CORE = ['studio/', 'studio/studio.css', 'studio/js/app.js', 'studio/js/arrange.js', 'studio/js/db.js', 'studio/js/engine.js', 'studio/js/i18n.js', 'studio/js/link.js', 'studio/js/made.js', 'studio/js/notes.js', 'studio/js/panels.js', 'studio/js/player.js', 'studio/js/record.js', 'studio/js/recorder.js', 'studio/js/share.js', 'studio/js/song.js', 'studio/js/tap-worklet.js', 'studio/js/timeline.js', 'studio/js/tour.js', 'studio/js/ui.js', 'studio/js/video.js', 'studio/lang/ml.json', 'studio/lang/hi.json', 'studio/lang/ta.json', 'shared/base.css', 'shared/bird.js', 'shared/catalog.js', 'shared/install.js', 'engine/engine.js', 'engine/club.js', 'vendor/lame.min.js', 'vendor/mp4-muxer.min.js', 'engine/worker.js', 'fonts/anek-latin.woff2', 'brand/icon.svg', 'brand/favicon.svg', 'manifest.webmanifest', 'sounds/flute.hum'];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  // instruments saved by an earlier version move to the lasting store, old demos and everything else from it goes
  const store = await caches.open(SOUNDS); for (const r of await store.keys()) if (r.url.includes('/demo/')) await store.delete(r);
  for (const k of await caches.keys()) { if (k === SOUNDS) continue; const c = await caches.open(k); for (const r of await c.keys()) if (r.url.includes('/sounds/') && !(await store.match(r))) await store.put(r, await c.match(r)); if (k !== APP) await caches.delete(k); }
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range')) return; const kept = /\/(sounds|fonts)\//.test(u.pathname) ? SOUNDS : /\/demo\//.test(u.pathname) ? APP : '';
  // instruments and letters never change, so they are kept for good. The demos are kept until the next version
  if (kept) { e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => { if (r.status === 200) { const copy = r.clone(); caches.open(kept).then(c => c.put(u.pathname, copy)).catch(() => {}); } return r; }))); return; }
  // everything else: newest first, saved copy when there is no connection
  e.respondWith(fetch(e.request).then(r => { if (r.status === 200 && r.type === 'basic') { const copy = r.clone(); caches.open(APP).then(c => c.put(u.pathname, copy)).catch(() => {}); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit || caches.match(u.pathname.replace(/index\.html$/, '')) || Response.error())));
});
