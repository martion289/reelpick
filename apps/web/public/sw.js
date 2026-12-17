const CACHE_VERSION = 'v4';
const CACHE_NAME = `reelpick-shell-${CACHE_VERSION}`;
const SHELL_URLS = ['/offline.html', '/manifest.json', '/favicon.svg', '/icons/icon-192.png'];
const MAX_CACHED_ASSETS = 30;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_URLS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter(
            (k) =>
              (k.startsWith('reelpick-shell-') || k.startsWith('syncreel-shell-')) &&
              k !== CACHE_NAME
          )
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function putAssetWithCap(request, response) {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response);
  const keys = await cache.keys();
  const assetKeys = keys.filter((k) => new URL(k.url).pathname.startsWith('/assets/'));
  if (assetKeys.length > MAX_CACHED_ASSETS) {
    await Promise.all(
      assetKeys.slice(0, assetKeys.length - MAX_CACHED_ASSETS).map((k) => cache.delete(k))
    );
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match('/offline.html')) || Response.error();
      })
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              putAssetWithCap(request, res.clone()).catch(() => undefined);
            }
            return res;
          })
      )
    );
    return;
  }

  if (SHELL_URLS.includes(url.pathname) || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const net = fetch(request)
          .then((res) => {
            if (res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone)).catch(() => undefined);
            }
            return res;
          })
          .catch(() => cached);
        return cached || net;
      })
    );
  }
});
