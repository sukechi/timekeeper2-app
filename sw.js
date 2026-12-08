/**
 * TCラベル service worker.
 *
 * Cache discipline:
 * - CACHE_VERSION is DERIVED AT BUILD TIME from a hash of the precache
 *   asset list and contents (scripts/inject-precache.mjs). It changes
 *   exactly when shipped assets change — never by hand, so a forgotten
 *   manual bump can no longer pin users to a stale app shell.
 * - The precache includes the built JS/CSS assets (injected at build
 *   time), so the app starts offline after the FIRST visit.
 * - Tesseract OCR assets (~11MB) are NOT precached: they are lazy-loaded
 *   on first sync-screen use and kept in a separate stable cache
 *   (OCR_CACHE) that survives app-shell updates, so updating the app
 *   never forces an OCR re-download at a venue.
 * - Same-origin GET requests are cache-first with runtime caching.
 */

// Replaced at build time with 'tcl-<hash of precache assets>'. The
// 'tcl-dev' fallback only exists before injection (dev / unbuilt use).
const CACHE_VERSION = 'tcl-59606d272f33';

// Replaced at build time by scripts/inject-precache.mjs with the hashed
// asset URLs emitted into dist/assets. The empty fallback keeps this
// source valid before injection (dev / unbuilt use).
const BUILD_ASSETS = ["./assets/index-BvfCWSI0.js","./assets/index-DG9nuJTI.css"];

const OCR_CACHE = 'tclabel-ocr-v1';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  ...BUILD_ASSETS,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_VERSION && key !== OCR_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // OCR assets: stable cache, cache-first.
  if (url.pathname.includes('/tesseract/')) {
    event.respondWith(
      caches.open(OCR_CACHE).then((cache) =>
        cache.match(request).then(
          (cached) =>
            cached ??
            fetch(request).then((response) => {
              if (response.ok) {
                const copy = response.clone();
                void cache.put(request, copy);
              }
              return response;
            }),
        ),
      ),
    );
    return;
  }

  // ignoreSearch is scoped to navigations only: page URLs may carry
  // query strings, but asset URLs must match exactly so future
  // query-versioned assets cannot collide in the cache.
  const matchOptions = { ignoreSearch: request.mode === 'navigate' };

  event.respondWith(
    caches.match(request, matchOptions).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => {
          // Offline and not cached: for page navigations, fall back to the
          // precached app shell so the app still starts.
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        });
    }),
  );
});
