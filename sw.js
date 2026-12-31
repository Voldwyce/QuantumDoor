// Quantum Door sin conexión: el código se pide a la red y cae a la caché; las texturas y librerías, al revés.
const CACHE = 'qdoor-v7';
const CORE = ['./', 'index.html', 'style.css', 'main.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  ...['engine', 'worlds', 'door', 'water', 'galaxia', 'ruinas', 'dunas', 'mar', 'fish', 'habitacion'].map((f) => `scenes/${f}.js`),
  ...['clouds', 'galaxy', 'nebula', 'noise', 'rock', 'stone', 'wood'].map((f) => `assets/${f}.webp`),
  ...['galaxia', 'ruinas', 'dunas', 'mar', 'habitacion'].flatMap((f) => [`assets/gallery/${f}-cerrada.webp`, `assets/gallery/${f}-abierta.webp`])];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
const put = (req, res) => { if (res.ok && (res.type === 'basic' || res.type === 'cors')) { const c = res.clone(); caches.open(CACHE).then((k) => k.put(req, c)); } return res; };
self.addEventListener('fetch', (e) => {
  const { request: r } = e; if (r.method !== 'GET' || !r.url.startsWith('http')) return;
  const u = new URL(r.url), fixed = u.origin !== location.origin || /\/(assets|icons)\//.test(u.pathname);
  const find = () => caches.match(r, { ignoreSearch: u.origin === location.origin });
  e.respondWith(fixed ? find().then((h) => h || fetch(r).then((x) => put(r, x))) : fetch(r).then((x) => put(r, x)).catch(find));
});
