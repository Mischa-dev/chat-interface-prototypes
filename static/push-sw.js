/* Push only: deliberately NO fetch handler, caches, offline shell or auth-token storage. */
self.addEventListener('push', event => {
  // Server sends only a generic update. Ignore arbitrary payload fields to keep lock screens private.
  event.waitUntil(self.registration.showNotification('nook', {
    body: 'An assistant has an update. Open nook to view it.',
    icon: '/icon-192.png', badge: '/icon-192.png', tag: 'nook-update', data: { url: '/' }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) { await client.focus(); return; }
    }
    await self.clients.openWindow('/');
  })());
});
