// At switch-over the classic app moves to /classic/ and this app takes the site root.
// Old shared grocery and guest list links (kuteos.com/?grocery=… or ?guests=…) still point
// at the root, so send them on to the classic app, which shows those lists.

type Place = { pathname: string; search: string; hash: string }

/** Where an old share link should go, or null to carry on with this app. */
export function classicShareRedirect(place: Place, base: string): string | null {
  // Only at the site root: while this app lives at /next/ the classic app is still at the root.
  if (base !== '/') return null
  // The classic app only acts on a non-empty value (src/main.js in classic/).
  const params = new URLSearchParams(place.search)
  if (!params.get('grocery') && !params.get('guests')) return null
  return `/classic/${place.search}${place.hash}`
}
