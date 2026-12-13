// Client-side instant search across items, categories, captures and pages.
// Private journal and gratitude entries are deliberately excluded so they stay
// strictly on their own pages. Pure logic (no React or Supabase) for easy testing.
import { getKind } from '@kuteos/core'
import type { CaptureRow, CategoryRow, ItemRow } from '@kuteos/core'
import { activeCategories, isDone, itemUrl, readingStatus, UNFILED } from './logic.ts'

export interface QuickPage {
  id: string
  label: string
  section: string
  href: string
  keywords: readonly string[]
}

export const QUICK_PAGES: readonly QuickPage[] = [
  { id: 'today', label: 'Today', section: 'Today', href: '#today', keywords: ['home', 'dashboard', 'morning', 'evening', 'overview'] },
  { id: 'now', label: 'To do', section: 'Do', href: '#now', keywords: ['tasks', 'next', 'todo', 'inbox', 'triage', 'sort', 'capture'] },
  { id: 'categories', label: 'Categories', section: 'Do', href: '#categories', keywords: ['lists', 'folders', 'tags', 'projects', 'areas'] },
  { id: 'ideas', label: 'Idea map', section: 'Do', href: '#ideas', keywords: ['graph', 'links', 'connections', 'notes', 'thoughts'] },
  { id: 'jobs', label: 'Jobs', section: 'Do', href: '#jobs', keywords: ['applications', 'career', 'work', 'interviews', 'cv', 'roles'] },
  { id: 'dumps', label: 'Dumps', section: 'Do', href: '#dumps', keywords: ['captures', 'history', 'voice', 'audio', 'photos', 'transcript'] },
  { id: 'reading', label: 'Articles', section: 'Read', href: '#reading', keywords: ['reading', 'links', 'bookmarks', 'unread', 'save'] },
  { id: 'quotes', label: 'Quotes', section: 'Read', href: '#quotes', keywords: ['highlights', 'passages', 'sayings', 'authors'] },
  { id: 'news', label: 'News', section: 'Read', href: '#news', keywords: ['rss', 'feeds', 'headlines'] },
  { id: 'papers', label: 'Papers', section: 'Read', href: '#papers', keywords: ['research', 'arxiv', 'academic', 'science', 'orcid'] },
  { id: 'shelf', label: 'Shelf', section: 'Read', href: '#shelf', keywords: ['books', 'podcasts', 'films', 'movies', 'shows', 'media'] },
  { id: 'practice', label: 'Habits', section: 'Practice', href: '#habits', keywords: ['routine', 'streaks', 'daily', 'morning', 'evening'] },
  { id: 'meditate', label: 'Meditate', section: 'Practice', href: '#meditate', keywords: ['timer', 'breath', 'breathing', 'mindfulness', 'calm'] },
  { id: 'gym', label: 'Gym', section: 'Practice', href: '#gym', keywords: ['workout', 'training', 'lifting', 'weights', 'exercise', 'sets', 'reps', 'routine'] },
  { id: 'journal', label: 'Journal', section: 'Practice', href: '#journal', keywords: ['diary', 'writing', 'affirmations', 'story', 'reflect'] },
  { id: 'weekend', label: 'Overview', section: 'Weekend', href: '#weekend', keywords: ['weekend', 'saved', 'plans', 'tickets', 'going out'] },
  { id: 'parties', label: 'Parties', section: 'Weekend', href: '#parties', keywords: ['weekend', 'club', 'dj', 'concerts', 'festivals', 'music', 'nightlife', 'events', 'going out'] },
  { id: 'culture', label: 'Culture', section: 'Weekend', href: '#culture', keywords: ['weekend', 'exhibitions', 'museums', 'theatre', 'film', 'talks', 'classical', 'art', 'events'] },
  { id: 'vakitler', label: 'Namaz vakitleri', section: 'Gratitude', href: '#gratitude', keywords: ['prayer', 'times', 'namaz', 'vakit', 'ezan', 'imsak', 'iftar', 'ramazan', 'diyanet'] },
  { id: 'kible', label: 'Kıble', section: 'Gratitude', href: '#kible', keywords: ['qibla', 'kible', 'compass', 'pusula', 'mecca', 'kaaba', 'kabe'] },
  { id: 'dini-gunler', label: 'Dini Günler', section: 'Gratitude', href: '#dini-gunler', keywords: ['religious', 'days', 'holidays', 'kandil', 'bayram', 'ramazan', 'calendar', 'takvim'] },
  { id: 'kaza', label: 'Kaza Takibi', section: 'Gratitude', href: '#kaza', keywords: ['missed', 'prayers', 'kaza', 'namaz', 'count', 'tracker'] },
  { id: 'numbers', label: 'Numbers', section: 'Account', href: '#numbers', keywords: ['stats', 'review', 'weekly', 'activity', 'streaks', 'heatmap'] },
  { id: 'weather', label: 'Rain & weather', section: 'Today', href: '#weather', keywords: ['rain', 'radar', 'forecast', 'location', 'temperature'] },
  { id: 'settings', label: 'Settings', section: 'Account', href: '#settings', keywords: ['preferences', 'export', 'csv', 'json', 'backup', 'timezone', 'feeds', 'notifications'] },
]

const DEFAULT_PAGE_IDS = ['now', 'categories', 'reading', 'practice', 'meditate', 'numbers', 'settings']

export interface SearchData {
  items: readonly ItemRow[]
  categories: readonly CategoryRow[]
  captures: readonly CaptureRow[]
}

export interface ItemHit {
  item: ItemRow
  href: string
  url: string | null
  kindLabel: string
  categoryName: string | null
  categoryColour: string | null
  subtitle: string | null
  done: boolean
}

export interface CategoryHit {
  category: CategoryRow
  href: string
  openCount: number
}

export interface CaptureHit {
  capture: CaptureRow
  href: string
  title: string
}

export interface SearchResults {
  items: ItemHit[]
  categories: CategoryHit[]
  pages: QuickPage[]
  captures: CaptureHit[]
  emptyQuery: boolean
}

function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function hasWordPrefix(haystack: string, needle: string): boolean {
  if (!needle) return false
  return new RegExp(`(?:^|[\\s\\-_/.,:;("'’])${escapeRegExp(needle)}`).test(haystack)
}

function textValues(data: Record<string, unknown> | null | undefined): string[] {
  if (!data) return []
  const out: string[] = []
  for (const v of Object.values(data)) {
    if (typeof v === 'string' && v.trim()) out.push(v.trim())
  }
  return out
}

function stringField(data: Record<string, unknown> | null | undefined, key: string): string | null {
  const v = data?.[key]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

/** Where tapping an item from Quick Search takes the user. */
export function itemDestination(item: Pick<ItemRow, 'kind' | 'status' | 'category_id'>, activeCategoryIds: ReadonlySet<string>): string {
  switch (item.kind) {
    case 'article': {
      const status = readingStatus(item)
      return status === 'unread' ? '#reading' : `#reading/${status}`
    }
    case 'quote':
      return '#quotes'
    case 'book':
      return '#shelf'
    case 'job':
      return '#jobs'
    case 'idea':
      return item.category_id && activeCategoryIds.has(item.category_id)
        ? `#categories/${encodeURIComponent(item.category_id)}`
        : '#ideas'
    default:
      if (item.category_id && activeCategoryIds.has(item.category_id)) {
        return `#categories/${encodeURIComponent(item.category_id)}`
      }
      return item.kind === 'task' && !isDone(item) ? '#now' : `#categories/${UNFILED}`
  }
}

function itemSubtitle(item: ItemRow): string | null {
  const parts: string[] = []
  const company = stringField(item.data, 'company')
  const role = stringField(item.data, 'role')
  const author = stringField(item.data, 'author')
  const site = stringField(item.data, 'site')
  if (company) parts.push(company)
  if (role && role !== item.title) parts.push(role)
  if (author) parts.push(author)
  if (site) parts.push(site)
  if (item.person) parts.push(item.person)
  if (parts.length) return parts.join(' · ')
  if (item.body?.trim()) {
    const line = item.body.trim().split(/\r?\n/)[0] ?? ''
    return line.length > 80 ? `${line.slice(0, 79)}…` : line
  }
  return null
}

function captureTitle(capture: CaptureRow): string {
  const raw = capture.summary?.trim() || capture.raw_text?.trim() || capture.transcript?.trim() || capture.url?.trim() || 'Untitled dump'
  const line = raw.split(/\r?\n/)[0] ?? raw
  return line.length > 90 ? `${line.slice(0, 89)}…` : line
}

function scoreMatch(primary: string, secondary: string, fullQuery: string, tokens: readonly string[]): number {
  const combined = secondary ? `${primary} ${secondary}` : primary
  for (const token of tokens) {
    if (!combined.includes(token)) return 0
  }
  let score = 1
  if (primary === fullQuery) score += 120
  else if (primary.startsWith(fullQuery)) score += 85
  else if (hasWordPrefix(primary, fullQuery)) score += 60
  else if (primary.includes(fullQuery)) score += 40

  for (const token of tokens) {
    if (hasWordPrefix(primary, token)) score += 20
    else if (primary.includes(token)) score += 12
    else score += 5
  }
  return score
}

/** Searches items, active categories, pages and captures. */
export function searchAll(query: string, data: SearchData): SearchResults {
  const normalized = normalize(query.trim())
  const tokens = normalized ? normalized.split(/\s+/).filter(Boolean) : []
  const active = activeCategories(data.categories)
  const activeIds = new Set(active.map((c) => c.id))
  const byId = new Map(active.map((c) => [c.id, c]))

  const toItemHit = (item: ItemRow): ItemHit => {
    const cat = item.category_id ? byId.get(item.category_id) : undefined
    const kind = getKind(item.kind)
    return {
      item,
      href: itemDestination(item, activeIds),
      url: itemUrl(item),
      kindLabel: kind?.label ?? item.kind,
      categoryName: cat?.name ?? null,
      categoryColour: cat?.colour ?? null,
      subtitle: itemSubtitle(item),
      done: isDone(item),
    }
  }

  if (tokens.length === 0) {
    const pages = DEFAULT_PAGE_IDS
      .map((id) => QUICK_PAGES.find((p) => p.id === id))
      .filter((p): p is QuickPage => Boolean(p))
    const recentOpen = data.items
      .filter((i) => !isDone(i) && i.status !== 'archived')
      .slice()
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at))
      .slice(0, 5)
      .map(toItemHit)
    return { items: recentOpen, categories: [], pages, captures: [], emptyQuery: true }
  }

  const scoredItems: { hit: ItemHit; score: number }[] = []
  for (const item of data.items) {
    const cat = item.category_id ? byId.get(item.category_id) : undefined
    const kind = getKind(item.kind)
    const primary = normalize(item.title)
    const secondary = normalize(
      [item.body, item.person, cat?.name, kind?.label, kind?.plural, ...textValues(item.data)].filter(Boolean).join(' '),
    )
    const base = scoreMatch(primary, secondary, normalized, tokens)
    if (!base) continue
    const done = isDone(item)
    const score = base + (done ? 0 : 50) + (item.pinned ? 8 : 0)
    scoredItems.push({ hit: toItemHit(item), score })
  }
  scoredItems.sort(
    (a, b) => b.score - a.score || b.hit.item.updated_at.localeCompare(a.hit.item.updated_at) || a.hit.item.title.localeCompare(b.hit.item.title),
  )

  const openByCat = new Map<string, number>()
  for (const item of data.items) {
    if (!item.category_id || isDone(item)) continue
    openByCat.set(item.category_id, (openByCat.get(item.category_id) ?? 0) + 1)
  }
  const scoredCategories: { hit: CategoryHit; score: number }[] = []
  for (const category of active) {
    const primary = normalize(category.name)
    const secondary = normalize(category.scope)
    const score = scoreMatch(primary, secondary, normalized, tokens)
    if (!score) continue
    scoredCategories.push({
      hit: {
        category,
        href: `#categories/${encodeURIComponent(category.id)}`,
        openCount: openByCat.get(category.id) ?? 0,
      },
      score,
    })
  }
  scoredCategories.sort((a, b) => b.score - a.score || a.hit.category.name.localeCompare(b.hit.category.name))

  const scoredPages: { page: QuickPage; score: number }[] = []
  for (const page of QUICK_PAGES) {
    const primary = normalize(page.label)
    const secondary = normalize([page.section, ...page.keywords].join(' '))
    const score = scoreMatch(primary, secondary, normalized, tokens)
    if (!score) continue
    scoredPages.push({ page, score })
  }
  scoredPages.sort((a, b) => b.score - a.score || a.page.label.localeCompare(b.page.label))

  const scoredCaptures: { hit: CaptureHit; score: number }[] = []
  for (const capture of data.captures) {
    const title = captureTitle(capture)
    const primary = normalize(title)
    const secondary = normalize([capture.raw_text, capture.transcript, capture.summary, capture.url, capture.source].filter(Boolean).join(' '))
    const score = scoreMatch(primary, secondary, normalized, tokens)
    if (!score) continue
    scoredCaptures.push({
      hit: { capture, href: '#dumps', title },
      score,
    })
  }
  scoredCaptures.sort((a, b) => b.score - a.score || b.hit.capture.created_at.localeCompare(a.hit.capture.created_at))

  return {
    items: scoredItems.slice(0, 8).map((x) => x.hit),
    categories: scoredCategories.slice(0, 4).map((x) => x.hit),
    pages: scoredPages.slice(0, 5).map((x) => x.page),
    captures: scoredCaptures.slice(0, 4).map((x) => x.hit),
    emptyQuery: false,
  }
}
