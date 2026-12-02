/* Vitar Edit service worker.
 *
 * Strategy: the shell (HTML/JS/CSS) is network-first so a deploy lands the next
 * time the app opens — a cache-first shell would pin users to an old build
 * forever. Icons and the manifest are cache-first because they never change
 * without a new filename. Everything degrades to the cache when offline. */

const CACHE = 'vitar-v2';
const SHELL = ['./', './index.html', './app.js', './style.css', './config.js', './manifest.webmanifest'];
const ASSETS = ['./icons/icon-192.png?v=3', './icons/icon-512.png?v=3'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL).then(() => c.addAll(ASSETS).catch(() => {})))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // never cache the API or third-party calls
  if (url.origin !== location.origin) return;

  const isShell = /\.(html|js|css|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/');

  if (isShell) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req)
          .then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
            return res;
          })
          .catch(() => hit)
    )
  );
});
