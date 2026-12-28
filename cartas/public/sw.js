// Solo gestiona avisos: los precios se piden siempre al servidor, nunca se guardan aquí.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* aviso sin datos */ }
  e.waitUntil(self.registration.showNotification(d.title || 'CartaLab', { body: d.body || '', icon: '/icons/icon-192.png', data: { url: d.url || '/' } }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin);
  e.waitUntil((async () => {
    if (url.origin === self.location.origin) {
      const [win] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (win) { win.postMessage({ go: url.hash }); return win.focus(); }
    }
    return self.clients.openWindow(url.href);
  })());
});
