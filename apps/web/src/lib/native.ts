// The iPhone app (apps/ios) runs this same web app inside Capacitor. Its Share Extension
// keeps links and text shared from other apps; when the app opens or comes back to the
// front, they are taken here and go into the dump box (through share.ts), for the user
// to check and send. Nothing is sent on its own.

import { mergeShare, parseShare, SHARE_KEY } from './share.ts'

/**
 * True inside the iPhone app. Capacitor's native side defines `window.Capacitor` before the
 * page runs, so the website itself never loads @capacitor/core.
 */
export const isNativeApp =
  typeof window !== 'undefined' &&
  (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true

/** Sent when shared text has been added to the kept share, for an open dump box to take. */
export const SHARE_EVENT = 'kuteos:share'

/** One share as the Share Extension saved it (apps/ios/ios/App/Shared/SharedQueue.swift). */
export interface NativeShare {
  title?: string
  text?: string
  url?: string
}

interface KuteosSharePlugin {
  take(): Promise<{ items: NativeShare[] }>
}

let plugin: Promise<KuteosSharePlugin> | null = null
function kuteosShare(): Promise<KuteosSharePlugin> {
  plugin ??= import('@capacitor/core').then(({ registerPlugin }) => registerPlugin<KuteosSharePlugin>('KuteosShare'))
  return plugin
}

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** The dump text for the shares, oldest first, or null if none had anything to keep. */
export function nativeSharesText(items: NativeShare[]): string | null {
  let text = ''
  for (const item of items) {
    const params = new URLSearchParams()
    for (const key of ['title', 'text', 'url'] as const) {
      const value = item[key]
      if (typeof value === 'string' && value) params.set(key, value)
    }
    const shared = parseShare(`?${params}`)
    if (shared) text = mergeShare(text, shared)
  }
  return text || null
}

/** Adds the shares to the kept share (as takeShare does). True if anything was added. */
export function keepNativeShares(items: NativeShare[], store: Store): boolean {
  const shared = nativeSharesText(items)
  if (!shared) return false
  store.setItem(SHARE_KEY, mergeShare(store.getItem(SHARE_KEY) ?? '', shared))
  return true
}

async function takeShares(): Promise<void> {
  try {
    const { items } = await (await kuteosShare()).take()
    if (!keepNativeShares(Array.isArray(items) ? items : [], sessionStorage)) return
    window.dispatchEvent(new Event(SHARE_EVENT))
    // The screen with the dump box, as the desktop app's shortcut opens it (App.tsx).
    window.location.hash = '#now'
  } catch (error) {
    console.warn('Kuteos: could not take what was shared', error)
  }
}

/** In the iPhone app: takes shares now, and again whenever the app comes back to the front. */
export async function watchNativeShares(): Promise<void> {
  if (!isNativeApp) return
  await takeShares()
  const { App } = await import('@capacitor/app')
  await App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) void takeShares()
  })
}
