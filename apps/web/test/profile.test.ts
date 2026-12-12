import type { ProfileRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  addFeed,
  cleanFeedUrl,
  deviceTimeZone,
  feedList,
  feedProblem,
  isTime,
  profilePatch,
  removeFeed,
  sameTime,
  timeZoneOptions,
  toTimeInput,
} from '../src/lib/profile.ts'

const profile = (over: Partial<ProfileRow> = {}): ProfileRow => ({
  user_id: 'u1',
  time_zone: 'Europe/London',
  morning_time: '07:00:00',
  evening_time: '21:00:00',
  research_interests: '',
  news_feeds: [],
  notifications: {},
  created_at: '2026-12-12T00:00:00Z',
  updated_at: '2026-12-12T00:00:00Z',
  ...over,
})

describe('time zones', () => {
  it('reads the device time zone', () => {
    expect(deviceTimeZone()).toMatch(/\S/)
  })

  it('lists every zone once, sorted, with the device and saved ones added', () => {
    expect(timeZoneOptions(['Europe/Paris', 'America/New_York'], 'Europe/London', 'Europe/Paris', null)).toEqual([
      'America/New_York',
      'Europe/London',
      'Europe/Paris',
    ])
    expect(timeZoneOptions([], 'UTC')).toEqual(['UTC'])
  })
})

describe('times', () => {
  it('turns Postgres times into input values', () => {
    expect(toTimeInput('07:00:00')).toBe('07:00')
    expect(toTimeInput('7:05')).toBe('07:05')
    expect(toTimeInput('')).toBe('')
    expect(toTimeInput(null)).toBe('')
  })

  it('accepts real times only', () => {
    expect(isTime('06:30')).toBe(true)
    expect(isTime('23:59:59')).toBe(true)
    expect(isTime('24:00')).toBe(false)
    expect(isTime('12:60')).toBe(false)
    expect(isTime('6:30')).toBe(false)
    expect(isTime('')).toBe(false)
  })

  it('compares times whatever the seconds', () => {
    expect(sameTime('07:00', '07:00:00')).toBe(true)
    expect(sameTime('07:01', '07:00:00')).toBe(false)
  })
})

describe('news feeds', () => {
  it('cleans up typed addresses', () => {
    expect(cleanFeedUrl('  https://example.com/feed.xml ')).toBe('https://example.com/feed.xml')
    expect(cleanFeedUrl('example.com/rss')).toBe('https://example.com/rss')
    expect(cleanFeedUrl('http://news.site.org')).toBe('http://news.site.org/')
    expect(cleanFeedUrl('')).toBeNull()
    expect(cleanFeedUrl('not a url')).toBeNull()
    expect(cleanFeedUrl('javascript:alert(1)')).toBeNull()
    expect(cleanFeedUrl('ftp://example.com/feed')).toBeNull()
    expect(cleanFeedUrl('http://localhost/feed')).toBeNull()
    expect(cleanFeedUrl('http://printer.local/rss')).toBeNull()
    expect(cleanFeedUrl('http://app.localhost/rss')).toBeNull()
  })

  it('explains why a feed cannot be added', () => {
    const feeds = ['https://example.com/feed.xml']
    expect(feedProblem(feeds, 'nope')).toMatch(/web address/)
    expect(feedProblem(feeds, 'HTTPS://example.com/feed.xml')).toMatch(/already/)
    expect(feedProblem(feeds, 'other.com/feed')).toBeNull()
    const full = Array.from({ length: 20 }, (_, i) => `https://f${i}.com/rss`)
    expect(feedProblem(full, 'other.com/feed')).toMatch(/up to 20/)
  })

  it('adds and removes feeds without changing the original list', () => {
    const feeds = ['https://a.com/feed']
    expect(addFeed(feeds, 'b.com/feed')).toEqual(['https://a.com/feed', 'https://b.com/feed'])
    expect(addFeed(feeds, 'https://a.com/feed')).toEqual(feeds)
    expect(addFeed(feeds, 'bad')).toEqual(feeds)
    expect(removeFeed(feeds, 'https://a.com/feed')).toEqual([])
    expect(feeds).toEqual(['https://a.com/feed'])
  })

  it('keeps only strings from a stored list', () => {
    expect(feedList(['https://a.com', 3, null])).toEqual(['https://a.com'])
    expect(feedList({})).toEqual([])
    expect(feedList(null)).toEqual([])
  })
})

describe('profilePatch', () => {
  it('keeps only real changes', () => {
    const before = profile({ news_feeds: ['https://a.com/feed'] })
    expect(profilePatch(before, {})).toBeNull()
    expect(
      profilePatch(before, {
        time_zone: 'Europe/London',
        morning_time: '07:00',
        research_interests: '',
        news_feeds: ['https://a.com/feed'],
        notifications: {},
      }),
    ).toBeNull()
    expect(profilePatch(before, { time_zone: 'Asia/Tokyo', evening_time: '22:15' })).toEqual({
      time_zone: 'Asia/Tokyo',
      evening_time: '22:15',
    })
    expect(profilePatch(before, { news_feeds: [] })).toEqual({ news_feeds: [] })
    expect(profilePatch(before, { notifications: { morning: true } })).toEqual({ notifications: { morning: true } })
  })

  it('drops invalid values', () => {
    const before = profile()
    expect(profilePatch(before, { time_zone: '  ', morning_time: '25:00' })).toBeNull()
  })

  it('caps research interests', () => {
    const patch = profilePatch(profile(), { research_interests: 'x'.repeat(5000) })
    expect(patch?.research_interests).toHaveLength(4000)
  })
})
