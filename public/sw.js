// Dino Dash service worker: app shell cached so "vs computer" works offline.
const CACHE = 'dino-dash-v16';
const SHELL = [
  '/', '/index.html', '/style.css', '/style-classic.css', '/js/core.js', '/js/render.js', '/js/render3d.js', '/js/themes3d.js', '/js/app.js', '/manifest.webmanifest',
  '/vendor/three-bundle.js',
  '/models/trex.glb', '/models/raptor.glb', '/models/triceratops.glb', '/models/stegosaurus.glb',
  '/models/parasaurolophus.glb', '/models/apatosaurus.glb', '/models/dino.glb',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first (so updates land right away), cache as the offline fallback.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname === '/ws') return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then((hit) => hit || (req.mode === 'navigate' ? caches.match('/index.html') : Response.error()))),
  );
});
