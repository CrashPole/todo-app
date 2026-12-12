// The /next/ preview's service worker, replaced at the switch-over: it removes itself and its
// caches, then sends any open /next/ page to the new address (index.html here redirects to /).
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.map((key) => caches.delete(key)))
      await self.registration.unregister()
      const pages = await self.clients.matchAll({ type: 'window' })
      for (const page of pages) page.navigate('/')
    })(),
  )
})
