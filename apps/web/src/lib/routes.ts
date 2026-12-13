// The six tabs and the pages inside them, and how a `#` link maps onto them.
// Every hash the app has ever used keeps working: #now, #categories/<key>, #ideas,
// #reading/<status>, #jobs, #dumps and #settings land on their page inside the new tabs.
// #quotes, #news, #papers and #shelf open those pages in Read. #weather opens the weather detail from Today.
// #weekend (the Overview of saved events; #parties, #culture) opens the Weekend tab.
// Numbers sits under Settings (#numbers). #gratitude opens the Gratitude tab (namaz vakitleri,
// kıble, dini günler and kaza takibi, in Turkish), on its prayer times.

export type Tab = 'today' | 'do' | 'read' | 'practice' | 'weekend' | 'gratitude'

/** The pages inside the Do tab, in the order of its sub-tabs. */
export const DO_PAGES = ['now', 'categories', 'jobs', 'dumps'] as const
export type DoPage = (typeof DO_PAGES)[number] | 'ideas'

/** The pages inside the Read tab, in the order of its sub-tabs. */
export const READ_PAGES = ['reading', 'quotes', 'news', 'papers', 'shelf'] as const
export type ReadPage = (typeof READ_PAGES)[number]

/** The pages inside the Practice tab. */
export const PRACTICE_PAGES = ['meditate', 'gym', 'journal', 'habits'] as const
export type PracticePage = (typeof PRACTICE_PAGES)[number]

/** The pages inside the Weekend tab, in the order of its sub-tabs. */
export const WEEKEND_PAGES = ['overview', 'parties', 'culture'] as const
export type WeekendPage = (typeof WEEKEND_PAGES)[number]

/** The pages inside the Gratitude tab, in the order of its sub-tabs. */
export const GRATITUDE_PAGES = ['vakitler', 'kible', 'dini-gunler', 'kaza'] as const
export type GratitudePage = (typeof GRATITUDE_PAGES)[number]

/** The pages behind the account button, in the order of their sub-tabs. */
export const SETTINGS_PAGES = ['settings', 'numbers'] as const
export type SettingsPage = (typeof SETTINGS_PAGES)[number]

/**
 * Whether the floating "+" (new dump) shows. Not on To do, whose add bar has its own way to
 * dump, nor on Meditate, where it would cover the Start button and has no place during a sit,
 * nor on Kıble, where the compass fills the screen.
 */
export function showsDumpButton(route: Route): boolean {
  return !('page' in route) || (route.page !== 'now' && route.page !== 'meditate' && route.page !== 'kible')
}

export type Route =
  | { tab: 'today' }
  /** The weather detail, opened from the Today tile. */
  | { tab: 'today'; page: 'weather' }
  | { tab: 'do'; page: DoPage; sub: string | null }
  | { tab: 'read'; page: ReadPage; sub: string | null }
  | { tab: 'practice'; page: PracticePage }
  | { tab: 'weekend'; page: WeekendPage }
  | { tab: 'gratitude'; page: GratitudePage }
  /** Settings and Numbers sit behind the account button, in no tab. */
  | { tab: null; page: SettingsPage }

const decode = (s: string | undefined): string | null => {
  if (!s) return null
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function doRoute(page: string | undefined, sub: string | undefined): Route {
  if (page === 'categories') return { tab: 'do', page, sub: decode(sub) }
  if (page === 'ideas' || page === 'jobs' || page === 'dumps') return { tab: 'do', page, sub: null }
  return { tab: 'do', page: 'now', sub: null }
}

function practicePage(page: string | undefined): PracticePage {
  const p = page?.toLowerCase()
  return p === 'habits' || p === 'journal' || p === 'gym' ? p : 'meditate'
}

function weekendPage(page: string | undefined): WeekendPage {
  const p = page?.toLowerCase()
  return p === 'parties' || p === 'culture' ? p : 'overview'
}

function gratitudePage(page: string | undefined): GratitudePage {
  const p = page?.toLowerCase()
  if (p === 'kible' || p === 'kıble' || p === 'qibla') return 'kible'
  if (p === 'dini-gunler' || p === 'dini-günler') return 'dini-gunler'
  if (p === 'kaza') return 'kaza'
  return 'vakitler'
}

/** Where a `location.hash` lands. Anything unknown, and an empty hash, is Today. */
export function parseRoute(hash: string): Route {
  const [head, ...rest] = hash.replace(/^#\/?/, '').split('/')
  const first = (head ?? '').toLowerCase()
  switch (first) {
    case 'today':
      return rest[0]?.toLowerCase() === 'weather' ? { tab: 'today', page: 'weather' } : { tab: 'today' }
    case 'weather':
      return { tab: 'today', page: 'weather' }
    case 'practice':
      return { tab: 'practice', page: practicePage(rest[0]) }
    case 'meditate':
    case 'gym':
    case 'journal':
    case 'habits':
      return { tab: 'practice', page: first }
    case 'weekend':
      return { tab: 'weekend', page: weekendPage(rest[0]) }
    case 'parties':
    case 'culture':
      return { tab: 'weekend', page: first }
    case 'gratitude':
      return { tab: 'gratitude', page: gratitudePage(rest[0]) }
    case 'vakitler':
    case 'kible':
    case 'dini-gunler':
    case 'kaza':
      return { tab: 'gratitude', page: first }
    case 'numbers':
      return { tab: null, page: 'numbers' }
    case 'settings':
      return { tab: null, page: rest[0]?.toLowerCase() === 'numbers' ? 'numbers' : 'settings' }
    case 'do':
      return doRoute(rest[0], rest[1])
    case 'now':
    case 'categories':
    case 'ideas':
    case 'jobs':
    case 'dumps':
      return doRoute(first, rest[0])
    case 'read':
      if (rest[0] === 'quotes' || rest[0] === 'news' || rest[0] === 'papers' || rest[0] === 'shelf') return { tab: 'read', page: rest[0], sub: null }
      return { tab: 'read', page: 'reading', sub: rest[0] === 'reading' ? decode(rest[1]) : null }
    case 'quotes':
    case 'news':
    case 'papers':
    case 'shelf':
      return { tab: 'read', page: first, sub: null }
    case 'reading':
      return { tab: 'read', page: 'reading', sub: decode(rest[0]) }
    default:
      return { tab: 'today' }
  }
}

/** The hash a tab's button links to: its first page. */
export const TAB_HREF: Record<Tab, string> = {
  today: '#today',
  do: '#now',
  read: '#reading',
  practice: '#practice',
  weekend: '#weekend',
  gratitude: '#gratitude',
}

/** The hash for a page behind the account button. */
export function settingsHref(page: SettingsPage): string {
  return `#${page}`
}

/** The hash for a Do page; Categories and the Idea map share one sub-tab. */
export function doHref(page: DoPage): string {
  return `#${page}`
}

/** The hash for a Read page. */
export function readHref(page: ReadPage): string {
  return `#${page}`
}

/** Which Do sub-tab is lit for a page (the Idea map lives under Categories). */
export function doSubTab(page: DoPage): (typeof DO_PAGES)[number] {
  return page === 'ideas' ? 'categories' : page
}

/** The hash for a Practice page. */
export function practiceHref(page: PracticePage): string {
  return page === 'meditate' ? '#practice' : `#${page}`
}

/** The hash for a Weekend page. */
export function weekendHref(page: WeekendPage): string {
  return page === 'overview' ? '#weekend' : `#${page}`
}

/** The hash for a Gratitude page. */
export function gratitudeHref(page: GratitudePage): string {
  return page === 'vakitler' ? '#gratitude' : `#${page}`
}

/** A string key for a route, to scroll to the top when it changes. */
export function routeKey(route: Route): string {
  if (route.tab === null) return route.page
  if (route.tab === 'do' || route.tab === 'read' || route.tab === 'practice' || route.tab === 'weekend' || route.tab === 'gratitude') return `${route.tab}/${route.page}`
  if (route.tab === 'today' && 'page' in route) return 'today/weather'
  return route.tab
}
