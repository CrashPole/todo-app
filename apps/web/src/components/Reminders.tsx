// Settings: morning and evening reminders on this device, as web push (W1).
//
// Nothing is asked until a box is ticked: that tap asks for notification permission,
// subscribes this browser with the server's VAPID key and saves the subscription
// (push_subscriptions, one row per device). Unticking both removes it again.
import { X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { isDesktop } from '../lib/desktop.ts'
import { isNativeApp } from '../lib/native.ts'
import { toTimeInput } from '../lib/profile.ts'
import {
  deviceLabel,
  isIosDevice,
  keyBytes,
  pushSupport,
  sameKey,
  subscriptionKeys,
  supportText,
  VAPID_PUBLIC_KEY,
  type PushSupport,
} from '../lib/push.ts'
import { supabase } from '../lib/supabase.ts'

interface DeviceRow {
  id: string
  endpoint: string
  label: string | null
  morning: boolean
  evening: boolean
}

type Choice = Pick<DeviceRow, 'morning' | 'evening'>

function environmentSupport(): PushSupport {
  const nav = typeof navigator === 'undefined' ? null : navigator
  return pushSupport({
    vapidKey: VAPID_PUBLIC_KEY,
    isDesktop,
    isNativeApp,
    hasServiceWorker: !!nav && 'serviceWorker' in nav,
    hasPushManager: typeof window !== 'undefined' && 'PushManager' in window,
    hasNotification: typeof Notification !== 'undefined',
    permission: typeof Notification !== 'undefined' ? Notification.permission : null,
    isIos: !!nav && isIosDevice(nav.userAgent, nav.maxTouchPoints ?? 0),
    standalone:
      (typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches) ||
      (nav as Navigator & { standalone?: boolean } | null)?.standalone === true,
  })
}

/** The app's service worker, or null if it isn't running (as in development). */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))
  return Promise.race([navigator.serviceWorker.ready, timeout])
}

export function Reminders({ morningTime, eveningTime }: { morningTime: string; eveningTime: string }) {
  const [support, setSupport] = useState<PushSupport>(environmentSupport)
  const [reg, setReg] = useState<ServiceWorkerRegistration | null | undefined>(undefined)
  const [devices, setDevices] = useState<DeviceRow[]>([])
  const [endpoint, setEndpoint] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    if (support !== 'ok' && support !== 'denied') return
    void (async () => {
      const r = await registration()
      const sub = r ? await r.pushManager.getSubscription().catch(() => null) : null
      const { data } = await supabase.from('push_subscriptions').select('id, endpoint, label, morning, evening')
      if (!alive.current) return
      setReg(r)
      setEndpoint(sub?.endpoint ?? null)
      setDevices((data ?? []) as DeviceRow[])
    })()
    return () => {
      alive.current = false
    }
  }, [support])

  if (support !== 'ok') {
    return (
      <Section>
        <p className="muted small">{supportText(support)}</p>
      </Section>
    )
  }

  const mine = devices.find((d) => d.endpoint === endpoint) ?? null
  const others = devices.filter((d) => d !== mine)
  const choice: Choice = { morning: !!mine?.morning, evening: !!mine?.evening }

  async function change(next: Choice) {
    setBusy(true)
    setError(null)
    try {
      if (!next.morning && !next.evening) {
        if (mine) {
          const { error } = await supabase.from('push_subscriptions').delete().eq('id', mine.id)
          if (error) throw error
        }
        const sub = await reg?.pushManager.getSubscription()
        await sub?.unsubscribe().catch(() => false)
        setDevices((list) => list.filter((d) => d !== mine))
        setEndpoint(null)
        return
      }
      if (mine) {
        const { error } = await supabase.from('push_subscriptions').update(next).eq('id', mine.id)
        if (error) throw error
        setDevices((list) => list.map((d) => (d === mine ? { ...d, ...next } : d)))
        return
      }
      // The first tick: ask, subscribe, save.
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        if (permission === 'denied') setSupport('denied')
        else setError('Kuteos needs permission to show notifications for reminders.')
        return
      }
      const key = keyBytes(VAPID_PUBLIC_KEY)!
      const r = reg ?? (await registration())
      if (!r) throw new Error("The app's service worker isn't running, so reminders can't be turned on here.")
      let sub = await r.pushManager.getSubscription()
      if (sub && !sameKey(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe().catch(() => false)
        sub = null
      }
      sub ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
      const keys = subscriptionKeys(sub.toJSON())
      if (!keys) throw new Error("This browser didn't give a usable push subscription.")
      const { data, error } = await supabase
        .rpc('save_push_subscription', {
          p_endpoint: keys.endpoint,
          p_p256dh: keys.p256dh,
          p_auth: keys.auth,
          p_label: deviceLabel(navigator.userAgent, navigator.maxTouchPoints ?? 0),
          p_morning: next.morning,
          p_evening: next.evening,
        })
        .single()
      if (error) throw error
      const row = data as DeviceRow
      setReg(r)
      setEndpoint(row.endpoint)
      setDevices((list) => [...list.filter((d) => d.endpoint !== row.endpoint), row])
    } catch (e) {
      console.warn('Kuteos: reminders', e)
      setError(e instanceof Error && e.message ? e.message : "Couldn't change reminders. Try again.")
    } finally {
      setBusy(false)
    }
  }

  async function forget(device: DeviceRow) {
    setError(null)
    const { error } = await supabase.from('push_subscriptions').delete().eq('id', device.id)
    if (error) setError("Couldn't remove that device. Try again.")
    else setDevices((list) => list.filter((d) => d.id !== device.id))
  }

  return (
    <Section>
      <p className="muted small">
        A nudge on this device at your morning and evening times, saying how many practices are still open. Only
        the count is sent, never what you wrote.
      </p>
      <fieldset className="settings-reminders" disabled={busy || reg === undefined}>
        <legend className="sr-only">Reminders on this device</legend>
        <label>
          <input type="checkbox" checked={choice.morning} onChange={(e) => void change({ ...choice, morning: e.target.checked })} />
          Morning, at {toTimeInput(morningTime)}
        </label>
        <label>
          <input type="checkbox" checked={choice.evening} onChange={(e) => void change({ ...choice, evening: e.target.checked })} />
          Evening, at {toTimeInput(eveningTime)}
        </label>
      </fieldset>
      {reg === null && (
        <p className="muted small">The app's offline helper isn't running in this window, so reminders can't be turned on here.</p>
      )}
      {error && (
        <p className="form-msg" role="alert">
          {error}
        </p>
      )}
      {others.length > 0 && (
        <>
          <p className="muted small">Also getting reminders:</p>
          <ul className="settings-feeds">
            {others.map((d) => (
              <li key={d.id}>
                <span className="settings-feed-url">
                  {d.label ?? 'Another device'} ({[d.morning && 'morning', d.evening && 'evening'].filter(Boolean).join(' and ')})
                </span>
                <button type="button" className="icon-button" aria-label={`Stop reminders on ${d.label ?? 'that device'}`} onClick={() => void forget(d)}>
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  )
}

function Section({ children }: { children: ReactNode }) {
  return (
    <div className="settings-group" role="group" aria-labelledby="reminders-heading">
      <h3 id="reminders-heading">Reminders</h3>
      {children}
    </div>
  )
}
