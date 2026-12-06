/**
 * TimeKeeper2 service worker.
 *
 * Cache discipline (learned from TimeKeeper v1):
 * - CACHE_VERSION is DERIVED AT BUILD TIME from a hash of the precache
 *   asset list and contents (scripts/inject-precache.mjs). It changes
 *   exactly when shipped assets change — never by hand, so a forgotten
 *   manual bump can no longer pin users to a stale app shell. Rapid
 *   version bumps caused cache contention (flicker / black screen) on
 *   iOS in v1; derivation keeps bumps to one per shipped change.
 * - Updates apply only when the version string changes: the new worker
 *   precaches the app shell, activates, and deletes old caches.
 * - The precache includes the built JS/CSS assets (injected at build
 *   time), so the app starts offline after the FIRST visit — the first
 *   load's assets are fetched before this worker controls the page and
 *   would otherwise never enter the cache.
 * - Same-origin GET requests are cache-first with runtime caching.
 */

// Replaced at build time with 'tk2-<hash of precache assets>'. The
// 'tk2-dev' fallback only exists before injection (dev / unbuilt use).
const CACHE_VERSION = 'tk2-e3220d6e6eb1';

// Replaced at build time by scripts/inject-precache.mjs with the hashed
// asset URLs emitted into dist/assets. The empty fallback keeps this
// source valid before injection (dev / unbuilt use).
const BUILD_ASSETS = ["./assets/index-CHGAFjmP.css","./assets/index-DGmyRNWw.js"];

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
        Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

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
