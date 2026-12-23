// Push-only service worker: no offline caching.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('push', event => {
  let data = {}
  try { if (event.data) data = event.data.json() } catch (_) {}
  const title = data.title || 'The Warehouse'
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'There is an update from the warehouse.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: data.url || '/#/requests' }
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of all) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        await client.focus()
        if ('navigate' in client) { try { await client.navigate(target) } catch (_) {} }
        return
      }
    }
    await self.clients.openWindow(target)
  })())
})
