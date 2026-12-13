// The iPhone and Android apps (apps/ios, apps/android) run this same web app inside
// Capacitor. Their native share targets keep links and text shared from other apps; once
// someone is signed in, and whenever the app comes back to the front, they are taken here
// and saved as `share` dumps straight away, so a shared article is sorted into Read without
// a stop in the dump box. Only a share that can't be kept even on this device goes into the
// dump box instead (share.ts).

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
/** Takes what the Share Extension kept (and empties its queue). */
function takeFromApp(): Promise<{ items: NativeShare[] }> {
  plugin ??= import('@capacitor/core').then(({ registerPlugin }) => {
    const share = registerPlugin<KuteosSharePlugin>('KuteosShare')
    // Not the plugin itself: a Capacitor plugin answers to any method name, `then` included,
    // so a promise of one never settles.
    return { take: () => share.take() }
  })
  return plugin.then((p) => p.take())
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

/** Puts a share into the kept share (as takeShare does), for the dump box to take. */
export function keepForDumpBox(text: string, store: Store): void {
  store.setItem(SHARE_KEY, mergeShare(store.getItem(SHARE_KEY) ?? '', text))
}

/** Saving what was shared: App.tsx passes the real ones (addCapture and the dump box). */
export interface ShareSaver {
  /** Saves one share as a dump. Throws only if it couldn't be kept anywhere. */
  save(text: string): Promise<unknown>
  /** The fallback: into the dump box, to send by hand. */
  keep(text: string): void
}

/** Saves each share as its own dump, oldest first. Returns how many were saved and kept. */
export async function saveNativeShares(
  items: NativeShare[],
  saver: ShareSaver,
): Promise<{ saved: number; kept: number }> {
  let saved = 0
  let kept = 0
  for (const item of items) {
    const text = nativeSharesText([item])
    if (!text) continue
    try {
      await saver.save(text)
      saved++
    } catch {
      saver.keep(text)
      kept++
    }
  }
  return { saved, kept }
}

/** The short message after saving, or null when nothing was shared. */
export function savedNotice({ saved, kept }: { saved: number; kept: number }): string | null {
  if (kept) return saved ? 'Some shares are saved; the rest are in the dump box to send.' : 'What you shared is in the dump box to send.'
  if (!saved) return null
  return saved === 1 ? 'Saved what you shared. Kuteos is filing it in Read.' : `Saved ${saved} shares. Kuteos is filing them in Read.`
}

/**
 * In the iPhone app, for the signed-in user: takes and saves shares now, and again whenever
 * the app comes back to the front. Returns a clean-up for sign-out.
 */
export function watchNativeShares(
  saver: ShareSaver,
  notify: (text: string, inRead: boolean) => void,
): () => void {
  if (!isNativeApp) return () => {}
  let stopped = false
  let busy = false
  const take = async () => {
    if (stopped || busy) return
    busy = true
    try {
      const { items } = await takeFromApp()
      const result = await saveNativeShares(Array.isArray(items) ? items : [], saver)
      const notice = savedNotice(result)
      if (notice) notify(notice, result.kept === 0)
    } catch (error) {
      console.warn('Kuteos: could not take what was shared', error)
    } finally {
      busy = false
    }
  }
  void take()
  const listener = import('@capacitor/app').then(({ App }) =>
    App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void take()
    }),
  )
  return () => {
    stopped = true
    void listener.then((l) => l.remove())
  }
}
