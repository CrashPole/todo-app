// Pull down from the top of a page to refresh the app, as in most phone apps. The iPhone app's
// web view has no pull-to-refresh of its own, and a refresh is the quickest way to see the
// newest data and version.

/** Finger travel before a pull shows, so a tap or a small wobble isn't one. */
export const PULL_START = 12
/** How far the circle has come down when letting go refreshes. */
export const PULL_TRIGGER = 70
/** The furthest the circle comes down. */
export const PULL_MAX = 104

/** How far the circle has come down for a finger that has moved `dy` down: half, up to a stop. */
export function pullShown(dy: number): number {
  if (dy <= PULL_START) return 0
  return Math.min(PULL_MAX, (dy - PULL_START) * 0.5)
}

/** Letting go at this distance refreshes. */
export const pullReady = (shown: number) => shown >= PULL_TRIGGER

interface PullPlace {
  scrollY: number
  /** A window such as New dump or search is open: a refresh would lose what's in it. */
  windowOpen: boolean
  target: Element | null
}

/** Whether a touch here may start a pull: the page is at the top, and the touch isn't in a field or a list scrolled down. */
export function pullAllowed({ scrollY, windowOpen, target }: PullPlace): boolean {
  if (scrollY > 0 || windowOpen) return false
  for (let el = target; el; el = el.parentElement) {
    if (el.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-no-pull]')) return false
    if (el.scrollTop > 0) return false
  }
  return true
}
