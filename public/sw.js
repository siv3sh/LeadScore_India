// Only for notifications. Pages always load from the network, so nobody is
// left on an old version.
self.addEventListener('push', (event) => {
  event.waitUntil(
    fetch('/api/push/message', { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((message) =>
        self.registration.showNotification(message?.title ?? 'Your list for today is ready', {
          body: message?.body ?? 'Open LeadScore to see who to contact.',
          icon: '/icon-192.png',
          badge: '/icon-96.png',
          // A new count replaces the old one instead of piling up.
          tag: message?.tag ?? 'today',
          renotify: true,
        })
      )
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async (windows) => {
      const open = windows[0];
      if (!open) return self.clients.openWindow('/');
      await open.focus();
      return open.navigate('/');
    })
  );
});
