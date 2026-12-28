'use strict';
// Haelt die Dateien der App vor und zeigt Benachrichtigungen an. Daten der API gehen nie hier durch.
// Der Server setzt Version und Dateiliste ein. Aendert sich eine Datei, entsteht so ein neuer Service Worker.
const HUELLE = `familie-app-${'__VERSION__'}`;
const DATEIEN = ['__DATEIEN__'];

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(HUELLE);
  // Alles oder nichts: Scheitert eine Datei, bleibt die bisherige Version in Betrieb.
  await c.addAll(DATEIEN.map((p) => new Request(p, { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('familie-app-') && name !== HUELLE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !DATEIEN.includes(url.pathname)) return;
  e.respondWith(caches.open(HUELLE).then((c) => c.match(url.pathname)).then((r) => r || fetch(e.request)));
});

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* Standardtext */ }
  const n = m.notification || {};
  // Nach einem Neustart des Servers: Schon dieser Abruf schliesst eine verschluesselte App wieder auf, wenn das Geraet angemeldet ist.
  const wecke = () => fetch('/api/state', { cache: 'no-store', credentials: 'same-origin' }).catch(() => {});
  // Safari reicht nur Nachrichten zum Wecken hierher weiter und zeigt sie dann selbst an.
  if (!e.data && e.notification) return e.waitUntil(wecke());
  e.waitUntil(Promise.all([self.registration.showNotification(n.title || 'Family App', {
    body: n.body || '', icon: '/icons/icon-192.png', lang: 'de', data: { url: n.navigate || '/' },
  }), m.wecken && wecke()]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = new URL(e.notification.data?.url || '/', self.location.origin);
    const ziel = url.origin === self.location.origin ? url.href : '/';
    const [fenster] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!fenster) return self.clients.openWindow(ziel);
    await fenster.focus();
    if (fenster.url !== ziel) await fenster.navigate(ziel).catch(() => {});
  })());
});
