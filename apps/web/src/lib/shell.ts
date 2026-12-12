// Where this copy of the web app came from decides how it stays up to date.

interface Place {
  protocol: string
  hostname: string
}

/**
 * True when this page is the website: in a browser, or loaded live from kuteos.com by the
 * iPhone and desktop apps. The website keeps itself current and ready offline with a service
 * worker. A copy bundled inside an older install of an app (capacitor://, tauri://,
 * http://tauri.localhost) can't use one, and was updated by reinstalling the app instead.
 */
export function isWebsite(place: Place): boolean {
  if (place.protocol === 'https:') return true
  return place.protocol === 'http:' && place.hostname !== 'tauri.localhost'
}
