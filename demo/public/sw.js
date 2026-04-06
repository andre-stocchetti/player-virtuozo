/**
 * Service Worker for Virtuozo Player.
 *
 * Caches SoundFont files and impulse responses for instant loading
 * on subsequent visits. Uses cache-first strategy for large audio assets.
 */

const CACHE_NAME = 'virtuozo-audio-v1';

// URL patterns to cache (SoundFonts, impulse responses, WASM modules)
const CACHEABLE_PATTERNS = [
  /\.sf[23]$/i,
  /\.wasm$/i,
  /impulse|sampled\/IR/i,
  /scala_milan/i,
  /FluidR3/i,
];

function shouldCache(url) {
  return CACHEABLE_PATTERNS.some((pattern) => pattern.test(url));
}

// Install — pre-cache nothing, let runtime caching handle it
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

// Activate — clean old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

// Fetch — cache-first for audio assets, network-first for everything else
self.addEventListener('fetch', (event) => {
  const url = event.request.url;

  if (!shouldCache(url)) return; // Let browser handle non-cacheable requests

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) => {
        if (cached) {
          console.info(`[SW] Cache hit: ${url.split('/').pop()}`);
          return cached;
        }

        return fetch(event.request).then((response) => {
          // Only cache successful responses
          if (response.ok) {
            const size = response.headers.get('content-length');
            console.info(
              `[SW] Caching: ${url.split('/').pop()} (${size ? Math.round(size / 1024) + ' KB' : 'unknown size'})`
            );
            cache.put(event.request, response.clone());
          }
          return response;
        });
      })
    )
  );
});
