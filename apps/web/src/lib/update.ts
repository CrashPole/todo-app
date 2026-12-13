// Keeping the apps on the newest version. The iPhone and Mac apps load kuteos.com and are
// mostly brought back from the background rather than opened afresh, and the service worker
// only looks for a new version when a page is opened. So an app could run an old version for
// days, with fixes published long before. Coming back after a while now looks as well.

/** How long Kuteos must have been out of sight before coming back looks for a new version. */
export const RESUME_CHECK_MS = 60_000

type Page = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>

/** Calls `check` when the page is shown again after being hidden for a while. Returns a stop. */
export function checkOnResume(check: () => void, page: Page = document, now: () => number = Date.now): () => void {
  let hiddenAt: number | null = page.visibilityState === 'hidden' ? now() : null
  const onChange = () => {
    if (page.visibilityState === 'hidden') {
      hiddenAt ??= now()
      return
    }
    const away = hiddenAt === null ? 0 : now() - hiddenAt
    hiddenAt = null
    if (away >= RESUME_CHECK_MS) check()
  }
  page.addEventListener('visibilitychange', onChange)
  return () => page.removeEventListener('visibilitychange', onChange)
}

let registration: ServiceWorkerRegistration | null = null

/** Kept from main.tsx, so a pull-to-refresh can look for a new version before it reloads. */
export function rememberRegistration(r: ServiceWorkerRegistration): void {
  registration = r
}

/** How long a pull-to-refresh waits for a new version to download before reloading anyway. */
export const UPDATE_WAIT_MS = 12_000
/** How long the look itself (fetching the service worker) may take. */
const LOOK_MS = 4_000

type Worker = Pick<ServiceWorker, 'state' | 'addEventListener' | 'removeEventListener'>
type Registration = { update(): Promise<unknown>; installing: Worker | null; waiting: Worker | null }

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Resolves true once `worker` is in charge (activated), false if it fails or `ms` runs out. */
export function whenActive(worker: Worker, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer)
      worker.removeEventListener('statechange', onChange)
      resolve(ok)
    }
    const onChange = () => {
      if (worker.state === 'activated') done(true)
      else if (worker.state === 'redundant') done(false)
    }
    const timer = setTimeout(() => done(false), ms)
    worker.addEventListener('statechange', onChange)
    onChange()
  })
}

/**
 * Looks for a new version and, if one is downloading, waits until it is in charge, so the
 * reload after a pull brings it. A new version is a few dozen files and can take a while on a
 * slow connection; `onFound` is called as soon as one is on its way. Resolves true when a new
 * version is in place, false when there was none (or it didn't arrive in time).
 */
export async function updateBeforeReload(
  onFound: () => void = () => {},
  r: Registration | null = registration,
  ms = UPDATE_WAIT_MS,
): Promise<boolean> {
  if (!r) return false
  const start = Date.now()
  await Promise.race([r.update().catch(() => {}), wait(LOOK_MS)])
  // One may already be on its way from an earlier look (coming back to the app starts one).
  const worker = r.installing ?? r.waiting
  if (!worker) return false
  onFound()
  return whenActive(worker, Math.max(0, ms - (Date.now() - start)))
}

declare const __KUTEOS_BUILD__: string | undefined

/** When this version was built, shown in Settings so it's easy to tell which one is running. */
export const BUILD = typeof __KUTEOS_BUILD__ === 'string' ? __KUTEOS_BUILD__ : 'development'
