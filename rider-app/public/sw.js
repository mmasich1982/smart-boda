// rider-app/public/sw.js
// Service worker for the Smart Apps PWA. This is what makes the app installable and
// usable with no connectivity — the actual offline data (trips, fuel entries, etc.) is
// already handled by src/offline/LocalStore.js's IndexedDB adapter; this worker's job is
// purely to cache the APP SHELL (JS/CSS/HTML/icons) so the app itself loads with no network.
// SMART APPS: bump this number on EVERY release. A new name makes every installed copy drop its old cache and load the new app.
const CACHE_NAME = 'smart-apps-shell-v3';     // v3: fixes Back after Correct / Void in Smart Bizna Transactions (and makes updates reach installed apps)
const APP_SHELL = ['/', '/manifest.json', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()) // activate the new SW immediately, don't wait for all tabs to close
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const isUpgrade = names.some((n) => n !== CACHE_NAME);          // an older version was installed on this phone
    await Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)));
    await self.clients.claim();
    // UPDATE REACH: an app that is already open is still running the OLD code. On an upgrade, reload the open windows once so the person gets the
    // fix without uninstalling. All business data lives in IndexedDB (not in the page), so nothing recorded is lost by the reload.
    if (isUpgrade) {
      const open = await self.clients.matchAll({ type: 'window' });
      open.forEach((c) => { try { c.navigate(c.url); } catch (e) { /* ignore: the next launch loads the new version anyway */ } });
    }
  })());
});

// Cache-first for same-origin static assets (JS bundles, images, fonts) — these are
// content-hashed by the bundler, so a cache hit is always safe. Network-first for
// everything else (in particular, API calls to the backend must never be served stale).
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const isApiCall = url.pathname.startsWith('/trips') || url.pathname.startsWith('/onboarding')
    || url.pathname.startsWith('/financial') || url.pathname.startsWith('/fuel-maintenance')
    || url.pathname.startsWith('/compliance') || url.pathname.startsWith('/admin')
    || url.pathname.startsWith('/auth') || url.pathname.startsWith('/restore');       // SMART APPS: login, session and restore calls are never cached
  if (event.request.method !== 'GET' || isApiCall || url.origin !== self.location.origin) {
    return; // let the network handle it directly — this is app-shell caching only
  }

  // THE PAGE ITSELF (index.html) is NETWORK-FIRST. It names the current JS bundle, so serving it from the cache (as v2 did) kept installed apps on the
  // old code for ever. Offline, the cached copy is used. The hashed JS/CSS/images below stay cache-first (a hit is always safe).
  const isPage = event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html';
  if (isPage) {
    event.respondWith(
      fetch(event.request).then((response) => {
        if (response && response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)); }
        return response;
      }).catch(() => caches.match('/'))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      }).catch(() => caches.match('/')); // offline + not cached yet: fall back to the app shell
    })
  );
});
