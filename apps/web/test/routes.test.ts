import { describe, expect, it } from 'vitest'
import { doSubTab, gratitudeHref, parseRoute, practiceHref, readHref, routeKey, settingsHref, showsDumpButton, TAB_HREF, weekendHref } from '../src/lib/routes.ts'

describe('parseRoute', () => {
  it('opens the weather detail from Today', () => {
    expect(parseRoute('#weather')).toEqual({ tab: 'today', page: 'weather' })
    expect(parseRoute('#today/weather')).toEqual({ tab: 'today', page: 'weather' })
    expect(routeKey(parseRoute('#weather'))).toBe('today/weather')
    expect(routeKey(parseRoute('#today'))).toBe('today')
  })

  it('opens Today on an empty or unknown hash', () => {
    expect(parseRoute('')).toEqual({ tab: 'today' })
    expect(parseRoute('#')).toEqual({ tab: 'today' })
    expect(parseRoute('#today')).toEqual({ tab: 'today' })
    expect(parseRoute('#nonsense/here')).toEqual({ tab: 'today' })
  })

  it('keeps every old hash working', () => {
    expect(parseRoute('#now')).toEqual({ tab: 'do', page: 'now', sub: null })
    expect(parseRoute('#categories')).toEqual({ tab: 'do', page: 'categories', sub: null })
    expect(parseRoute('#categories/home%20life')).toEqual({ tab: 'do', page: 'categories', sub: 'home life' })
    expect(parseRoute('#ideas')).toEqual({ tab: 'do', page: 'ideas', sub: null })
    expect(parseRoute('#jobs')).toEqual({ tab: 'do', page: 'jobs', sub: null })
    expect(parseRoute('#dumps')).toEqual({ tab: 'do', page: 'dumps', sub: null })
    expect(parseRoute('#reading')).toEqual({ tab: 'read', page: 'reading', sub: null })
    expect(parseRoute('#reading/read')).toEqual({ tab: 'read', page: 'reading', sub: 'read' })
    expect(parseRoute('#settings')).toEqual({ tab: null, page: 'settings' })
  })

  it('accepts a leading slash and the new tab names', () => {
    expect(parseRoute('#/now')).toEqual({ tab: 'do', page: 'now', sub: null })
    expect(parseRoute('#do')).toEqual({ tab: 'do', page: 'now', sub: null })
    expect(parseRoute('#do/jobs')).toEqual({ tab: 'do', page: 'jobs', sub: null })
    expect(parseRoute('#do/categories/work')).toEqual({ tab: 'do', page: 'categories', sub: 'work' })
    expect(parseRoute('#read')).toEqual({ tab: 'read', page: 'reading', sub: null })
    expect(parseRoute('#read/reading/archived')).toEqual({ tab: 'read', page: 'reading', sub: 'archived' })
    expect(parseRoute('#quotes')).toEqual({ tab: 'read', page: 'quotes', sub: null })
    expect(parseRoute('#read/quotes')).toEqual({ tab: 'read', page: 'quotes', sub: null })
    expect(parseRoute(readHref('quotes'))).toEqual({ tab: 'read', page: 'quotes', sub: null })
    expect(parseRoute('#news')).toEqual({ tab: 'read', page: 'news', sub: null })
    expect(parseRoute('#read/news')).toEqual({ tab: 'read', page: 'news', sub: null })
    expect(parseRoute(readHref('news'))).toEqual({ tab: 'read', page: 'news', sub: null })
    expect(parseRoute(readHref('reading'))).toEqual({ tab: 'read', page: 'reading', sub: null })
    expect(parseRoute('#papers')).toEqual({ tab: 'read', page: 'papers', sub: null })
    expect(parseRoute('#read/papers')).toEqual({ tab: 'read', page: 'papers', sub: null })
    expect(parseRoute(readHref('papers'))).toEqual({ tab: 'read', page: 'papers', sub: null })
    expect(parseRoute('#shelf')).toEqual({ tab: 'read', page: 'shelf', sub: null })
    expect(parseRoute('#read/shelf')).toEqual({ tab: 'read', page: 'shelf', sub: null })
    expect(parseRoute(readHref('shelf'))).toEqual({ tab: 'read', page: 'shelf', sub: null })
    expect(parseRoute('#practice')).toEqual({ tab: 'practice', page: 'meditate' })
    expect(parseRoute('#habits')).toEqual({ tab: 'practice', page: 'habits' })
    expect(parseRoute('#practice/habits')).toEqual({ tab: 'practice', page: 'habits' })
    expect(parseRoute('#meditate')).toEqual({ tab: 'practice', page: 'meditate' })
    expect(parseRoute('#practice/meditate')).toEqual({ tab: 'practice', page: 'meditate' })
    // Weekend tab: Parties and Culture.
    // Weekend opens on the Overview of saved events.
    expect(parseRoute('#weekend')).toEqual({ tab: 'weekend', page: 'overview' })
    expect(parseRoute('#weekend/overview')).toEqual({ tab: 'weekend', page: 'overview' })
    expect(parseRoute('#weekend/parties')).toEqual({ tab: 'weekend', page: 'parties' })
    expect(parseRoute('#weekend/culture')).toEqual({ tab: 'weekend', page: 'culture' })
    expect(parseRoute('#weekend/other')).toEqual({ tab: 'weekend', page: 'overview' })
    expect(parseRoute('#parties')).toEqual({ tab: 'weekend', page: 'parties' })
    expect(parseRoute('#culture')).toEqual({ tab: 'weekend', page: 'culture' })
    expect(parseRoute(weekendHref('overview'))).toEqual({ tab: 'weekend', page: 'overview' })
    expect(parseRoute(weekendHref('parties'))).toEqual({ tab: 'weekend', page: 'parties' })
    expect(parseRoute(weekendHref('culture'))).toEqual({ tab: 'weekend', page: 'culture' })
    // Gratitude is the Turkish prayer tab; it opens on the prayer times.
    expect(parseRoute('#gratitude')).toEqual({ tab: 'gratitude', page: 'vakitler' })
    expect(parseRoute('#gratitude/kible')).toEqual({ tab: 'gratitude', page: 'kible' })
    expect(parseRoute('#gratitude/kıble')).toEqual({ tab: 'gratitude', page: 'kible' })
    expect(parseRoute('#kible')).toEqual({ tab: 'gratitude', page: 'kible' })
    expect(parseRoute('#dini-gunler')).toEqual({ tab: 'gratitude', page: 'dini-gunler' })
    expect(parseRoute('#gratitude/other')).toEqual({ tab: 'gratitude', page: 'vakitler' })
    expect(parseRoute('#kaza')).toEqual({ tab: 'gratitude', page: 'kaza' })
    expect(parseRoute('#gratitude/kaza')).toEqual({ tab: 'gratitude', page: 'kaza' })
    for (const page of ['vakitler', 'kible', 'dini-gunler', 'kaza'] as const) {
      expect(parseRoute(gratitudeHref(page))).toEqual({ tab: 'gratitude', page })
    }
    expect(parseRoute('#practice/gratitude')).toEqual({ tab: 'practice', page: 'meditate' })
    expect(parseRoute('#journal')).toEqual({ tab: 'practice', page: 'journal' })
    expect(parseRoute('#gym')).toEqual({ tab: 'practice', page: 'gym' })
    expect(parseRoute('#practice/gym')).toEqual({ tab: 'practice', page: 'gym' })
    expect(parseRoute(practiceHref('gym'))).toEqual({ tab: 'practice', page: 'gym' })
    expect(parseRoute('#practice/journal')).toEqual({ tab: 'practice', page: 'journal' })
    expect(parseRoute(practiceHref('journal'))).toEqual({ tab: 'practice', page: 'journal' })
    expect(parseRoute('#practice/other')).toEqual({ tab: 'practice', page: 'meditate' })
    // Numbers sits under Settings.
    expect(parseRoute('#numbers')).toEqual({ tab: null, page: 'numbers' })
    expect(parseRoute('#settings/numbers')).toEqual({ tab: null, page: 'numbers' })
    expect(parseRoute(settingsHref('numbers'))).toEqual({ tab: null, page: 'numbers' })
    expect(parseRoute(settingsHref('settings'))).toEqual({ tab: null, page: 'settings' })
    expect(parseRoute('#Today')).toEqual({ tab: 'today' })
  })

  it('survives a badly encoded part', () => {
    expect(parseRoute('#categories/%E0%A4%A')).toEqual({ tab: 'do', page: 'categories', sub: '%E0%A4%A' })
  })

  it('round-trips every tab link', () => {
    expect(parseRoute(TAB_HREF.today).tab).toBe('today')
    expect(parseRoute(TAB_HREF.do).tab).toBe('do')
    expect(parseRoute(TAB_HREF.read).tab).toBe('read')
    expect(parseRoute(TAB_HREF.practice).tab).toBe('practice')
    expect(parseRoute(TAB_HREF.weekend).tab).toBe('weekend')
    expect(parseRoute(TAB_HREF.gratitude).tab).toBe('gratitude')
    expect(Object.keys(TAB_HREF)).toEqual(['today', 'do', 'read', 'practice', 'weekend', 'gratitude'])
  })
})

describe('doSubTab and routeKey', () => {
  it('lights Categories for the Idea map', () => {
    expect(doSubTab('ideas')).toBe('categories')
    expect(doSubTab('jobs')).toBe('jobs')
  })

  it('gives each page its own key, ignoring the sub-selection', () => {
    expect(routeKey(parseRoute('#categories/a'))).toBe(routeKey(parseRoute('#categories/b')))
    expect(routeKey(parseRoute('#now'))).not.toBe(routeKey(parseRoute('#jobs')))
    expect(routeKey(parseRoute('#settings'))).toBe('settings')
    expect(routeKey(parseRoute('#numbers'))).toBe('numbers')
    expect(routeKey(parseRoute(''))).toBe('today')
    expect(routeKey(parseRoute('#practice'))).not.toBe(routeKey(parseRoute('#habits')))
    expect(routeKey(parseRoute('#weekend'))).toBe('weekend/overview')
    expect(routeKey(parseRoute('#parties'))).toBe('weekend/parties')
    expect(routeKey(parseRoute('#culture'))).toBe('weekend/culture')
    expect(routeKey(parseRoute('#gratitude'))).toBe('gratitude/vakitler')
  })

  it('links the Practice pages', () => {
    expect(parseRoute(practiceHref('meditate'))).toEqual({ tab: 'practice', page: 'meditate' })
    expect(parseRoute(practiceHref('habits'))).toEqual({ tab: 'practice', page: 'habits' })
  })
})

describe('the floating new dump button', () => {
  it('shows everywhere but To do, Meditate and Kıble', () => {
    expect(showsDumpButton(parseRoute('#today'))).toBe(true)
    expect(showsDumpButton(parseRoute('#weather'))).toBe(true)
    expect(showsDumpButton(parseRoute('#reading'))).toBe(true)
    expect(showsDumpButton(parseRoute('#habits'))).toBe(true)
    expect(showsDumpButton(parseRoute('#practice'))).toBe(false)
    expect(showsDumpButton(parseRoute('#numbers'))).toBe(true)
    expect(showsDumpButton(parseRoute('#categories'))).toBe(true)
    expect(showsDumpButton(parseRoute('#now'))).toBe(false)
    expect(showsDumpButton(parseRoute('#meditate'))).toBe(false)
    expect(showsDumpButton(parseRoute('#gratitude'))).toBe(true)
    expect(showsDumpButton(parseRoute('#weekend'))).toBe(true)
    expect(showsDumpButton(parseRoute('#culture'))).toBe(true)
    expect(showsDumpButton(parseRoute('#kible'))).toBe(false)
  })
})
