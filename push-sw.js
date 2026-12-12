// Reminders (W1): added to the generated service worker with workbox importScripts
// (vite.config.ts), so precaching and the offline app shell stay as they are.
//
// `push`: the push-reminders Edge Function sends { title, body, url, tag }, where url is a
// hash inside the app ("#today"). `notificationclick`: focus an open Kuteos window and move
// it to that page, or open a new one.
/* eslint-env serviceworker */

const KUTEOS_OPEN = 'kuteos:open'

/** Only a hash inside the app, so a message can never open another site. */
function kuteosHash(value) {
  return typeof value === 'string' && /^#[A-Za-z0-9/_-]*$/.test(value) ? value : '#today'
}

function kuteosText(value, fallback, max) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : fallback
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const scope = self.registration.scope
  const title = kuteosText(data.title, 'Kuteos', 80)
  const options = {
    body: kuteosText(data.body, 'Time for your practices.', 200),
    tag: kuteosText(data.tag, 'kuteos-reminder', 40),
    renotify: false,
    icon: new URL('icon-192.png', scope).href,
    badge: new URL('icon-192.png', scope).href,
    data: { hash: kuteosHash(data.url) },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const hash = kuteosHash(event.notification.data && event.notification.data.hash)
  const scope = self.registration.scope
  const target = new URL(scope).href.replace(/#.*$/, '') + hash
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((client) => client.url.startsWith(scope))
      if (open) {
        open.postMessage({ type: KUTEOS_OPEN, hash })
        return open.focus()
      }
      return self.clients.openWindow(target)
    }),
  )
})
