// Share to Kuteos: the installed app is a share target (see the manifest in
// vite.config.ts). The phone opens it with ?title=&text=&url=. The shared values are
// taken out of the address bar at start and kept for this tab (sessionStorage) until
// someone is signed in; then the dump box shows them as a link dump to send.
// Nothing is sent on its own.

export const SHARE_PARAMS = ['title', 'text', 'url'] as const
export const SHARE_KEY = 'kuteos.share'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const URL_RE = /https?:\/\/[^\s<>"]+/i

function firstUrl(text: string): string | null {
  const found = text.match(URL_RE)
  if (!found) return null
  return found[0].replace(/[.,;:!?'\]}]+$/, '')
}

function tidy(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

/**
 * The dump text for shared values, or null if nothing was shared. Android often puts
 * the link inside `text` (with `url` empty); a link in both places appears once.
 */
export function parseShare(search: string): string | null {
  const params = new URLSearchParams(search)
  if (!SHARE_PARAMS.some((p) => params.has(p))) return null
  const title = tidy(params.get('title') ?? '')
  let text = tidy(params.get('text') ?? '')
  let url = (params.get('url') ?? '').trim()
  if (!url) url = firstUrl(text) ?? firstUrl(title) ?? ''
  if (url) text = tidy(text.split(url).join(' '))
  // Without text, the page title is the note (unless it is just the link again).
  const note = text || (url && title.includes(url) ? '' : title)
  const dump = [note, url].filter(Boolean).join('\n')
  return dump || null
}

/** The address without the share parameters, or null if there were none. */
export function withoutShare(href: string): string | null {
  const u = new URL(href)
  if (!SHARE_PARAMS.some((p) => u.searchParams.has(p))) return null
  for (const p of SHARE_PARAMS) u.searchParams.delete(p)
  return u.pathname + u.search + u.hash
}

/** Puts shared text into the box: after an unsaved draft on a new line, never over it. */
export function mergeShare(draft: string, shared: string): string {
  if (!draft.trim()) return shared
  if (draft.includes(shared)) return draft
  return `${draft.replace(/\s+$/, '')}\n${shared}`
}

/**
 * At start: takes shared values out of the address bar and keeps them for this tab.
 * A second share before sign-in is added to the first.
 */
export function takeShare(
  loc: Pick<Location, 'href' | 'search'>,
  history: Pick<History, 'replaceState' | 'state'>,
  store: Store,
): void {
  const clean = withoutShare(loc.href)
  if (clean === null) return
  const shared = parseShare(loc.search)
  history.replaceState(history.state, '', clean)
  if (!shared) return
  try {
    store.setItem(SHARE_KEY, mergeShare(store.getItem(SHARE_KEY) ?? '', shared))
  } catch {
    // ignore
  }
}

/** The kept shared text (and forgets it), or null. */
export function claimShare(store: Store): string | null {
  try {
    const shared = store.getItem(SHARE_KEY)
    store.removeItem(SHARE_KEY)
    return shared || null
  } catch {
    return null
  }
}
