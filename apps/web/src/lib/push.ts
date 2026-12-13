// Reminders as web push (W1): the pure parts, so they can be tested without a browser.
// The Settings section (components/Reminders.tsx) does the asking and subscribing; the
// service worker side is public/push-sw.js; the sending is the push-reminders Edge Function.

/** The server's public VAPID key, from the build (VITE_VAPID_PUBLIC_KEY). Empty until set up. */
export const VAPID_PUBLIC_KEY: string = String(import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim()

/** What the service worker posts when a reminder is tapped while Kuteos is open. */
export const OPEN_MESSAGE = 'kuteos:open'

export type PushSupport =
  /** Ready: reminders can be turned on here. */
  | 'ok'
  /** The build has no VAPID key, so push isn't set up yet. */
  | 'no-key'
  /** The desktop app: no web push there. */
  | 'desktop'
  /** The iPhone app: no web push there, and a free Apple account can't send native push. */
  | 'iphone-app'
  /** The Android app: web push runs in Chrome or the Home Screen app, not inside the app's WebView. */
  | 'android-app'
  /** iPhone or iPad in a Safari tab: push only works in the Home Screen app. */
  | 'ios-install'
  /** This browser has no web push. */
  | 'unsupported'
  /** Notifications are blocked for this site. */
  | 'denied'

export interface PushEnvironment {
  vapidKey: string
  isDesktop: boolean
  isNativeApp?: boolean
  hasServiceWorker: boolean
  hasPushManager: boolean
  hasNotification: boolean
  permission: NotificationPermission | null
  isIos: boolean
  standalone: boolean
}

/** Whether reminders can be turned on here, and if not, why. */
export function pushSupport(env: PushEnvironment): PushSupport {
  if (env.isDesktop) return 'desktop'
  if (env.isNativeApp) return env.isIos ? 'iphone-app' : 'android-app'
  if (!keyBytes(env.vapidKey)) return 'no-key'
  if (env.isIos && !env.standalone) return 'ios-install'
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return 'unsupported'
  if (env.permission === 'denied') return 'denied'
  return 'ok'
}

/** True on an iPhone or iPad, including an iPad that says it is a Mac. */
export function isIosDevice(userAgent: string, maxTouchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

/** A base64url VAPID public key as bytes, or null unless it is a 65-byte P-256 point. */
export function keyBytes(key: string): Uint8Array<ArrayBuffer> | null {
  const clean = key.trim().replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!clean || !/^[A-Za-z0-9+/]+$/.test(clean)) return null
  try {
    const binary = atob(clean + '='.repeat((4 - (clean.length % 4)) % 4))
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
    return out.length === 65 && out[0] === 4 ? out : null
  } catch {
    return null
  }
}

/** Whether a subscription was made with this key (a new key needs a new subscription). */
export function sameKey(existing: ArrayBuffer | null | undefined, key: Uint8Array): boolean {
  if (!existing) return false
  const a = new Uint8Array(existing)
  return a.length === key.length && a.every((b, i) => b === key[i])
}

export interface SubscriptionKeys {
  endpoint: string
  p256dh: string
  auth: string
}

/** The parts the server needs from PushSubscription.toJSON(), or null if any is missing. */
export function subscriptionKeys(json: { endpoint?: string | null; keys?: Record<string, string> | null }): SubscriptionKeys | null {
  const endpoint = json.endpoint ?? ''
  const p256dh = json.keys?.p256dh ?? ''
  const auth = json.keys?.auth ?? ''
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return null
  return { endpoint, p256dh, auth }
}

/** "Safari on iPhone", "Chrome on Windows": a name for this device in Settings. */
export function deviceLabel(userAgent: string, maxTouchPoints = 0): string {
  const ua = userAgent
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /CrOS/.test(ua)
              ? 'ChromeOS'
              : /Linux/.test(ua)
                ? 'Linux'
                : null
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /Firefox\/|FxiOS/.test(ua)
        ? 'Firefox'
        : /SamsungBrowser/.test(ua)
          ? 'Samsung Internet'
          : /Chrome\/|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : null
  if (browser && os) return `${browser} on ${os}`
  return browser ?? os ?? 'This device'
}

/** The hash to go to when the service worker says a reminder was tapped, or null. */
export function openHash(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const { type, hash } = data as { type?: unknown; hash?: unknown }
  return type === OPEN_MESSAGE && typeof hash === 'string' && /^#[A-Za-z0-9/_-]*$/.test(hash) ? hash : null
}

/** What Settings says about reminders here, for each case that isn't 'ok'. */
export function supportText(support: Exclude<PushSupport, 'ok'>): string {
  switch (support) {
    case 'no-key':
      return "Reminders aren't set up yet: the server's push keys still need to be added. Nothing to do on your side."
    case 'desktop':
      return "The desktop app can't show reminders yet. Turn them on in your browser or on your phone instead."
    case 'iphone-app':
      return "The iPhone app can't show reminders yet. Turn them on in the Home Screen web app from kuteos.com instead."
    case 'android-app':
      return "The Android app can't show reminders yet. Turn them on in Chrome or the Home Screen web app from kuteos.com instead."
    case 'ios-install':
      return 'On iPhone and iPad, reminders work in the Home Screen app: tap Share, then Add to Home Screen, open Kuteos from there and turn them on.'
    case 'unsupported':
      return "This browser can't show reminders. Try a recent Chrome, Edge, Firefox or Safari."
    case 'denied':
      return 'Notifications are blocked for Kuteos in this browser. Allow them in the site settings, then come back here.'
  }
}
