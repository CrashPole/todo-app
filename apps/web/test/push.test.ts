import { describe, expect, it, vi } from 'vitest'
import code from '../public/push-sw.js?raw'
import viteConfig from '../vite.config.ts?raw'
import {
  deviceLabel,
  isIosDevice,
  keyBytes,
  openHash,
  OPEN_MESSAGE,
  pushSupport,
  sameKey,
  subscriptionKeys,
  supportText,
  VAPID_PUBLIC_KEY,
  type PushEnvironment,
} from '../src/lib/push.ts'

/** Bytes as base64url, the way browsers and web-push print keys. */
const b64url = (bytes: number[]) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

// A real-looking key: 0x04 then 64 bytes.
const KEY = b64url([4, ...Array.from({ length: 64 }, (_, i) => i)])

const env = (over: Partial<PushEnvironment> = {}): PushEnvironment => ({
  vapidKey: KEY,
  isDesktop: false,
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  permission: 'default',
  isIos: false,
  standalone: false,
  ...over,
})

describe('push support', () => {
  it('is ready with a key, a service worker, push and notifications', () => {
    expect(pushSupport(env())).toBe('ok')
    expect(pushSupport(env({ permission: 'granted' }))).toBe('ok')
  })

  it('says why not, in order', () => {
    expect(pushSupport(env({ isDesktop: true, vapidKey: '' }))).toBe('desktop')
    expect(pushSupport(env({ isNativeApp: true, isIos: true, vapidKey: '' }))).toBe('iphone-app')
    expect(pushSupport(env({ isNativeApp: true, isIos: false, vapidKey: '' }))).toBe('android-app')
    expect(pushSupport(env({ vapidKey: '' }))).toBe('no-key')
    expect(pushSupport(env({ vapidKey: 'not-a-key' }))).toBe('no-key')
    expect(pushSupport(env({ isIos: true, hasPushManager: false }))).toBe('ios-install')
    expect(pushSupport(env({ isIos: true, standalone: true }))).toBe('ok')
    expect(pushSupport(env({ hasPushManager: false }))).toBe('unsupported')
    expect(pushSupport(env({ permission: 'denied' }))).toBe('denied')
  })

  it('has words for every case', () => {
    for (const s of ['no-key', 'desktop', 'iphone-app', 'android-app', 'ios-install', 'unsupported', 'denied'] as const)
      expect(supportText(s)).toMatch(/\w/)
    expect(supportText('no-key')).toMatch(/aren't set up yet/)
    expect(supportText('android-app')).toMatch(/Android app/)
  })

  it('has no key in tests, so Settings explains push is not set up', () => {
    expect(VAPID_PUBLIC_KEY).toBe('')
  })

  it('knows an iPad that says it is a Mac', () => {
    expect(isIosDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true)
    expect(isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
  })
})

describe('keys and subscriptions', () => {
  it('reads a base64url P-256 key, with or without padding', () => {
    expect(keyBytes(KEY)?.length).toBe(65)
    expect(keyBytes(KEY + '=')?.length).toBe(65)
    expect(keyBytes('')).toBeNull()
    expect(keyBytes(b64url([4, 1, 2]))).toBeNull()
    expect(keyBytes(b64url([5, ...new Array(64).fill(0)]))).toBeNull()
    expect(keyBytes('!!!')).toBeNull()
  })

  it('compares the key a subscription was made with', () => {
    const key = keyBytes(KEY)!
    expect(sameKey(key.slice().buffer, key)).toBe(true)
    const other = key.slice()
    other[10] ^= 1
    expect(sameKey(other.buffer, key)).toBe(false)
    expect(sameKey(null, key)).toBe(false)
  })

  it('takes the endpoint and keys from a subscription', () => {
    const json = { endpoint: 'https://push.example.com/x', keys: { p256dh: 'BAAA', auth: 'abc' } }
    expect(subscriptionKeys(json)).toEqual({ endpoint: 'https://push.example.com/x', p256dh: 'BAAA', auth: 'abc' })
    expect(subscriptionKeys({ ...json, endpoint: 'http://push.example.com/x' })).toBeNull()
    expect(subscriptionKeys({ endpoint: json.endpoint, keys: { p256dh: 'BAAA' } })).toBeNull()
    expect(subscriptionKeys({ endpoint: json.endpoint })).toBeNull()
  })

  it('names the device', () => {
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone')
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36')).toBe('Chrome on Windows')
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0')).toBe('Edge on Windows')
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('Firefox on Mac')
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36')).toBe('Chrome on Android')
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 5)).toBe('Safari on iPad')
    expect(deviceLabel('')).toBe('This device')
  })

  it('only follows a hash from the service worker', () => {
    expect(openHash({ type: OPEN_MESSAGE, hash: '#today' })).toBe('#today')
    expect(openHash({ type: OPEN_MESSAGE, hash: '#practice/journal' })).toBe('#practice/journal')
    expect(openHash({ type: OPEN_MESSAGE, hash: 'https://evil.example.com/' })).toBeNull()
    expect(openHash({ type: OPEN_MESSAGE, hash: '#x"><script>' })).toBeNull()
    expect(openHash({ type: 'other', hash: '#today' })).toBeNull()
    expect(openHash(null)).toBeNull()
  })
})

describe('the service worker push handlers (public/push-sw.js)', () => {
  const SCOPE = 'https://kuteos.com/next/'

  function load(windows: { url: string; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> }[] = []) {
    const listeners: Record<string, (event: unknown) => void> = {}
    const shown: { title: string; options: Record<string, unknown> }[] = []
    const self = {
      addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn),
      registration: {
        scope: SCOPE,
        showNotification: (title: string, options: Record<string, unknown>) => {
          shown.push({ title, options })
          return Promise.resolve()
        },
      },
      clients: {
        matchAll: vi.fn(() => Promise.resolve(windows)),
        openWindow: vi.fn(() => Promise.resolve(null)),
      },
    }
    new Function('self', 'URL', code)(self, URL)
    return { listeners, shown, self }
  }

  async function push(sw: ReturnType<typeof load>, data: unknown) {
    let wait: Promise<unknown> = Promise.resolve()
    sw.listeners.push({
      data: { json: () => (typeof data === 'string' ? JSON.parse(data) : data) },
      waitUntil: (p: Promise<unknown>) => (wait = p),
    })
    await wait
  }

  async function click(sw: ReturnType<typeof load>, data: unknown) {
    let wait: Promise<unknown> = Promise.resolve()
    const close = vi.fn()
    sw.listeners.notificationclick({ notification: { data, close }, waitUntil: (p: Promise<unknown>) => (wait = p) })
    await wait
    expect(close).toHaveBeenCalled()
  }

  it('shows the reminder it is sent', async () => {
    const sw = load()
    await push(sw, { title: 'Good morning', body: '3 morning practices today. Tap to start.', url: '#today', tag: 'kuteos-morning' })
    expect(sw.shown).toHaveLength(1)
    expect(sw.shown[0].title).toBe('Good morning')
    expect(sw.shown[0].options).toMatchObject({
      body: '3 morning practices today. Tap to start.',
      tag: 'kuteos-morning',
      icon: `${SCOPE}icon-192.png`,
      data: { hash: '#today' },
    })
  })

  it('still shows something for an empty or broken message, and never another site', async () => {
    const sw = load()
    await push(sw, '{not json')
    await push(sw, { title: 'Hi', url: 'https://evil.example.com/' })
    expect(sw.shown.map((s) => s.title)).toEqual(['Kuteos', 'Hi'])
    expect(sw.shown[1].options.data).toEqual({ hash: '#today' })
  })

  it('opens Kuteos at the page when no window is open', async () => {
    const sw = load()
    await click(sw, { hash: '#today' })
    expect(sw.self.clients.openWindow).toHaveBeenCalledWith(`${SCOPE}#today`)
  })

  it('moves an open window to the page and focuses it', async () => {
    const win = { url: `${SCOPE}#numbers`, postMessage: vi.fn(), focus: vi.fn(() => Promise.resolve()) }
    const elsewhere = { url: 'https://kuteos.com/classic/', postMessage: vi.fn(), focus: vi.fn() }
    const sw = load([elsewhere, win])
    await click(sw, { hash: '#practice' })
    expect(win.postMessage).toHaveBeenCalledWith({ type: OPEN_MESSAGE, hash: '#practice' })
    expect(win.focus).toHaveBeenCalled()
    expect(elsewhere.focus).not.toHaveBeenCalled()
    expect(sw.self.clients.openWindow).not.toHaveBeenCalled()
  })

  it('is added to the generated service worker, keeping the rest of the set-up', () => {
    expect(viteConfig).toContain("importScripts: ['push-sw.js']")
    expect(viteConfig).toContain('navigateFallbackDenylist: [/^\\/classic(\\/|$)/, /^\\/next(\\/|$)/, /\\.ics$/]')
    expect(viteConfig).toContain('share_target')
    expect(viteConfig).toContain('skipWaiting: true')
    expect(viteConfig).toContain('clientsClaim: true')
    expect(viteConfig).toMatch(/globPatterns: \['\*\*\/\*\.\{js,css,html,svg,png,webmanifest\}'\]/)
  })
})
