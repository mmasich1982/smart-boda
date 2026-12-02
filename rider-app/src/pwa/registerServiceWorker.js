// rider-app/src/pwa/registerServiceWorker.js
// ADDED (ADDITIONAL_CRITICAL_MVP0_FEATURES.docx #1, PWA launch vehicle): registers
// public/sw.js so the app shell is cached and installable. Only ever called on web (see
// App.js) — expo-sqlite/react-native have no notion of a service worker at all.
//
// UPDATES: an installed app must pick up a new release without being uninstalled. So this (1) asks the browser to look for a new sw.js on every start,
// and whenever the app comes back to the front (no timer), and (2) reloads once when a NEW worker takes over. All business data is in
// IndexedDB, so a reload loses nothing.
export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;     // false on the very first install: no reload needed then
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    window.location.reload();
  });
  const start = () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      const check = () => reg.update().catch(() => {});             // offline: ignore
      check();
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    }).catch((err) => {
      console.warn('Service worker registration failed:', err); // non-fatal: app still works, just not offline-installable
    });
  };
  if (typeof document !== 'undefined' && document.readyState === 'complete') start(); else window.addEventListener('load', start);
}
