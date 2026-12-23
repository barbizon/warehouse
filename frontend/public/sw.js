self.addEventListener('push', event => {
  let data = { title: 'The Warehouse', body: 'There is an update from the warehouse.' }
  try { if (event.data) data = { ...data, ...event.data.json() } } catch (_) {}
  event.waitUntil(self.registration.showNotification(data.title || 'The Warehouse', {
    body: data.body || 'There is an update from the warehouse.',
    icon: '/icon.svg', badge: '/icon.svg', data: { url: data.url || '/' }
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(clients.openWindow(event.notification.data?.url || '/'))
})
