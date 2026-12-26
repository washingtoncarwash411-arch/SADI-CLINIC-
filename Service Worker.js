/* ==========================================================================
   SADI CLINIC — OP Record Manager Service Worker (iOS, Android & Desktop PWA)
   - Caches ONLY static application shell assets (HTML, manifest, icons).
   - NEVER caches POST requests, Apps Script / Google Drive API responses,
     cross-origin requests, or patient data JSON files.
   - NEVER modifies or clears localStorage or IndexedDB records.
   - Safe user-confirmed update mechanism via SKIP_WAITING message.
   ========================================================================== */
'use strict';

const CACHE_PREFIX = 'sadi-clinic-app-shell-';
const CACHE_NAME = CACHE_PREFIX + 'v1';

const APP_SHELL_ASSETS = [
  './OP3.html',
  './manifest.json',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './favicon-32x32.png',
  './favicon-16x16.png',
  './favicon.ico'
];

const ALLOWED_STATIC_PATHS = new Set([
  'op3.html',
  'manifest.json',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'favicon-32x32.png',
  'favicon-16x16.png',
  'favicon.ico'
]);

function isAllowedStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  const pathname = url.pathname || '';
  const lowerBase = pathname.substring(pathname.lastIndexOf('/') + 1).toLowerCase();
  if (pathname.endsWith('/')) return true;
  return ALLOWED_STATIC_PATHS.has(lowerBase);
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        APP_SHELL_ASSETS.map(function (assetUrl) {
          return cache.add(new Request(assetUrl, { cache: 'reload' })).catch(function () {
            // Do not fail installation if an optional icon file is absent on a host
            return null;
          });
        })
      );
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('message', function (event) {
  if (event && event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Strictly bypass all cross-origin requests (Google Apps Script, Google Drive, etc.)
  if (url.origin !== self.location.origin) return;

  // Strictly bypass any query-bearing API/data requests or non-manifest JSON files
  const lowerPath = (url.pathname || '').toLowerCase();
  if (lowerPath.endsWith('.json') && !lowerPath.endsWith('/manifest.json')) return;
  if (url.search && req.mode !== 'navigate') return;

  // Navigation requests (OP3.html): Network-First with safe offline cache fallback
  if (req.mode === 'navigate' || lowerPath.endsWith('/op3.html')) {
    event.respondWith(
      fetch(req)
        .then(function (networkRes) {
          if (networkRes && networkRes.ok && networkRes.type === 'basic') {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then(function (cache) {
              cache.put('./OP3.html', copy).catch(function () {});
            });
          }
          return networkRes;
        })
        .catch(function () {
          return caches.match('./OP3.html').then(function (cached) {
            return cached || caches.match(req);
          });
        })
    );
    return;
  }

  // Static app-shell assets (manifest, icons, favicons): Cache-First with background refresh
  if (isAllowedStaticAsset(url)) {
    event.respondWith(
      caches.match(req).then(function (cached) {
        const fetchPromise = fetch(req)
          .then(function (networkRes) {
            if (networkRes && networkRes.ok && networkRes.type === 'basic') {
              const copy = networkRes.clone();
              caches.open(CACHE_NAME).then(function (cache) {
                cache.put(req, copy).catch(function () {});
              });
            }
            return networkRes;
          })
          .catch(function () {
            return cached;
          });
        return cached || fetchPromise;
      })
    );
  }
});