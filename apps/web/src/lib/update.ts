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

/** Looks for a new version now. Resolves once the look is done, or at once without a service worker. */
export async function checkForUpdate(): Promise<void> {
  await registration?.update().catch(() => {})
}

declare const __KUTEOS_BUILD__: string | undefined

/** When this version was built, shown in Settings so it's easy to tell which one is running. */
export const BUILD = typeof __KUTEOS_BUILD__ === 'string' ? __KUTEOS_BUILD__ : 'development'
