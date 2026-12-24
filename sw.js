// Service worker: app shell + map tiles offline, push notifications.
const V = 'hs-v11';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/ai.js', 'js/geo.js', 'js/mapview.js', 'js/rules.js', 'js/store.js',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'data/berlin.json', 'manifest.webmanifest', 'img/icon-192.png', 'img/icon.svg'];
const TILES = 'hs-tiles', TILE_HOST = 'tiles.openfreemap.org';

// One missing file must never stop the worker from installing (no worker = no push, no offline).
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('hs-v') && k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Tile URLs carry a data version (/planet/20261201_001001_pt/14/…). Cache under a key
// without it, so tiles downloaded last week still work offline after an update.
const tileKey = (url) => url.replace(/\/planet\/[^/]+\/(\d+\/\d+\/\d+)/, '/planet/v/$1');
async function cacheFirst(cacheName, key, req) {
  const c = await caches.open(cacheName), hit = await c.match(key);
  if (hit) return hit;
  const res = await fetch(req); if (res.ok) c.put(key, res.clone()); return res;
}
async function networkFirst(cacheName, req, ms = 4000) {
  const c = await caches.open(cacheName);
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    const res = await fetch(req, { signal: ctl.signal }); clearTimeout(t);
    if (res.ok) c.put(req.url, res.clone()); return res;
  } catch (err) { const hit = await c.match(req.url); if (hit) return hit; throw err; }
}
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.host === TILE_HOST) {
    if (/\.(pbf|png|jpg|webp)$/.test(url.pathname) && url.pathname.includes('/planet/')) e.respondWith(cacheFirst(TILES, tileKey(req.url), req));
    else if (/\/(fonts|sprites|natural_earth)\//.test(url.pathname)) e.respondWith(cacheFirst(TILES, req.url, req));
    else e.respondWith(networkFirst(TILES, req)); // style + tilejson: fresh when online
    return;
  }
  if (url.origin !== location.origin || url.pathname.includes('/api/')) return;
  // App files: fresh when online (so updates arrive at once), cached copy when not.
  e.respondWith(networkFirst(V, req, 3500).catch(() => caches.match('index.html')));
});

// Pushes arrive without content; ask the server what happened (keeps it simple and private).
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let title = 'Hide+Seek', body = 'Something happened in your game.', code = '';
    try {
      const m = await (await caches.open('hs-meta')).match('game'), g = m ? await m.json() : null;
      if (g) { code = g.code; const r = await fetch('api/?a=peek', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(g) }); const j = await r.json(); if (j.title) { title = j.title; body = j.body; } }
    } catch { /* show the generic text */ }
    await self.registration.showNotification(title, { body, icon: 'img/icon-192.png', badge: 'img/icon-192.png', tag: 'hs', renotify: true, data: { code } });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const hash = e.notification.data?.code ? '#g/' + e.notification.data.code : '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => ws.length ? ws[0].focus().then((w) => { if (hash) w.postMessage({ open: hash }); }) : self.clients.openWindow('./' + hash)));
});
