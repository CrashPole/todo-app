// Pure helpers for the Settings screen and the profile row.
import type { ProfileRow } from '@kuteos/core'

/** The fields the Settings screen can change. */
export type ProfileEdit = Partial<
  Pick<ProfileRow, 'time_zone' | 'morning_time' | 'evening_time' | 'research_interests' | 'news_feeds' | 'notifications'>
>

export const RESEARCH_MAX = 4000
/** The server reads at most this many feeds per person. */
export const FEEDS_MAX = 20

/** The device's time zone, or UTC if the browser can't say. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/**
 * Every time zone the browser knows, sorted, always including `extra` (the device's and
 * the saved one), so the select can show them even on a browser with a short list.
 */
export function timeZoneOptions(supported: readonly string[], ...extra: (string | null | undefined)[]): string[] {
  const all = new Set(supported)
  for (const zone of extra) if (zone) all.add(zone)
  return [...all].sort((a, b) => a.localeCompare(b))
}

/** The browser's list of time zones (empty on browsers without `Intl.supportedValuesOf`). */
export function supportedTimeZones(): string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
  try {
    return intl.supportedValuesOf?.('timeZone') ?? []
  } catch {
    return []
  }
}

/** "07:00:00" (Postgres) to "07:00" (for <input type="time">). */
export function toTimeInput(value: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(value ?? '')
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''
}

/** True for "HH:MM" or "HH:MM:SS" with sensible hours and minutes. */
export function isTime(value: string): boolean {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value)
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60 && (m[3] === undefined || Number(m[3]) < 60)
}

/** Same time of day, whatever the seconds format: "07:00" equals "07:00:00". */
export function sameTime(a: string, b: string): boolean {
  return toTimeInput(a) === toTimeInput(b)
}

/**
 * A feed URL as typed, cleaned up: trims, adds https:// when there's no scheme, and
 * returns null unless it is an http(s) address with a host.
 */
export function cleanFeedUrl(input: string): string | null {
  let text = input.trim()
  if (!text) return null
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`
  try {
    const url = new URL(text)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    // Feeds are read by the server from the public internet, so local names are no use.
    if (!url.hostname.includes('.') || /\.(localhost|local|internal)\.?$/i.test(url.hostname)) return null
    return url.href
  } catch {
    return null
  }
}

/** Why a typed feed can't be added, or null if it can. */
export function feedProblem(feeds: readonly string[], input: string): string | null {
  const url = cleanFeedUrl(input)
  if (!url) return 'Enter a web address, like https://example.com/feed.xml.'
  if (feeds.length >= FEEDS_MAX) return `You can follow up to ${FEEDS_MAX} feeds.`
  if (feeds.some((f) => f.toLowerCase() === url.toLowerCase())) return "That feed is already on the list."
  return null
}

/** The list with a typed feed added at the end (unchanged if it isn't valid or is already there). */
export function addFeed(feeds: readonly string[], input: string): string[] {
  const url = cleanFeedUrl(input)
  if (!url || feedProblem(feeds, input)) return [...feeds]
  return [...feeds, url]
}

export function removeFeed(feeds: readonly string[], url: string): string[] {
  return feeds.filter((f) => f !== url)
}

/** Feeds as stored: only strings, so a bad value from the server can't break the screen. */
export function feedList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

/** Only the fields that really change (and are valid), or null if nothing does. */
export function profilePatch(before: ProfileRow, edit: ProfileEdit): ProfileEdit | null {
  const patch: ProfileEdit = {}
  if (edit.time_zone !== undefined) {
    const zone = edit.time_zone.trim()
    if (zone && zone !== before.time_zone) patch.time_zone = zone
  }
  for (const key of ['morning_time', 'evening_time'] as const) {
    const value = edit[key]
    if (value !== undefined && isTime(value) && !sameTime(value, before[key])) patch[key] = value
  }
  if (edit.research_interests !== undefined) {
    const text = edit.research_interests.slice(0, RESEARCH_MAX)
    if (text !== before.research_interests) patch.research_interests = text
  }
  if (edit.news_feeds !== undefined) {
    const feeds = feedList(edit.news_feeds)
    const old = feedList(before.news_feeds)
    if (feeds.length !== old.length || feeds.some((f, i) => f !== old[i])) patch.news_feeds = feeds
  }
  if (edit.notifications !== undefined && JSON.stringify(edit.notifications) !== JSON.stringify(before.notifications)) {
    patch.notifications = edit.notifications
  }
  return Object.keys(patch).length ? patch : null
}
