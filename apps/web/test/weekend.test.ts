import { describe, expect, it } from 'vitest'
import {
  addCustomInterests,
  cleanCity,
  comingWeekend,
  eventHost,
  eventTaskInput,
  formatEventWhen,
  formatLookedAt,
  formatWeekendRange,
  isAutoLookDue,
  readWeekendResponse,
  safeEventLink,
  savedByDay,
  ticketDueOn,
  weekendTileSummary,
  toggleInterest,
  visibleEvents,
  type WeekendEvent,
  type WeekendLook,
} from '../src/lib/weekend.ts'

function sampleEvent(over: Partial<WeekendEvent> = {}): WeekendEvent {
  return {
    id: 'e-1',
    weekend_start: '2026-12-18',
    category: 'parties',
    city: 'Amsterdam',
    name: 'Shelter Friday',
    venue: 'Shelter',
    starts_on: '2026-12-18',
    start_time: '23:00',
    price: '€22',
    reason: 'Matches techno and late night.',
    link: 'https://ra.co/events/123456',
    decision: 'new',
    item_id: null,
    fetched_at: '2026-12-17T08:00:00Z',
    ...over,
  }
}

describe('comingWeekend', () => {
  it('picks this week Friday–Sunday from Monday through Friday', () => {
    // Tue 15 Dec 2026
    const w = comingWeekend(new Date('2026-12-15T12:00:00Z'), 'Europe/Amsterdam')
    expect(w).toEqual({
      today: '2026-12-15',
      thursday: '2026-12-17',
      friday: '2026-12-18',
      sunday: '2026-12-20',
      from: '2026-12-18',
    })
  })

  it('keeps the ongoing weekend on Saturday and Sunday while advancing `from` to today', () => {
    // Sat 19 Dec 2026
    const sat = comingWeekend(new Date('2026-12-19T10:00:00Z'), 'Europe/Amsterdam')
    expect(sat.friday).toBe('2026-12-18')
    expect(sat.sunday).toBe('2026-12-20')
    expect(sat.from).toBe('2026-12-19')

    // Sun 20 Dec 2026
    const sun = comingWeekend(new Date('2026-12-20T10:00:00Z'), 'Europe/Amsterdam')
    expect(sun.friday).toBe('2026-12-18')
    expect(sun.from).toBe('2026-12-20')
  })

  it('respects the profile time zone across midnight', () => {
    // 2026-12-20 23:30 UTC is already Mon 21 Dec in Europe/Amsterdam (+01:00)
    const mon = comingWeekend(new Date('2026-12-20T23:30:00Z'), 'Europe/Amsterdam')
    expect(mon.today).toBe('2026-12-21')
    expect(mon.friday).toBe('2026-12-25')
  })
})

describe('isAutoLookDue', () => {
  const window = comingWeekend(new Date('2026-12-17T08:00:00Z'), 'Europe/Amsterdam')

  it('never runs without a city', () => {
    expect(isAutoLookDue(null, window, '  ', ['techno'], new Date('2026-12-17T08:00:00Z'), 'Europe/Amsterdam')).toBe(false)
  })

  it('runs on Thursday morning if the previous look happened earlier in the week', () => {
    const wedLook: WeekendLook = {
      weekend_start: '2026-12-18',
      category: 'parties',
      city: 'Amsterdam',
      interests: ['techno'],
      looked_at: '2026-12-16T15:00:00Z',
    }
    // Before 06:00 Thu local -> not yet
    expect(isAutoLookDue(wedLook, window, 'Amsterdam', ['techno'], new Date('2026-12-17T04:30:00Z'), 'Europe/Amsterdam')).toBe(false)
    // 07:00 Thu local -> refresh due!
    expect(isAutoLookDue(wedLook, window, 'Amsterdam', ['techno'], new Date('2026-12-17T06:00:00Z'), 'Europe/Amsterdam')).toBe(true)

    const thuLook: WeekendLook = { ...wedLook, looked_at: '2026-12-17T06:05:00Z' }
    expect(isAutoLookDue(thuLook, window, 'Amsterdam', ['techno'], new Date('2026-12-17T08:00:00Z'), 'Europe/Amsterdam')).toBe(false)
  })

  it('detects city or interest changes', () => {
    const look: WeekendLook = {
      weekend_start: '2026-12-18',
      category: 'parties',
      city: 'Amsterdam',
      interests: ['techno'],
      looked_at: '2026-12-17T07:00:00Z',
    }
    expect(isAutoLookDue(look, window, 'Berlin', ['techno'], new Date('2026-12-17T08:00:00Z'), 'Europe/Amsterdam')).toBe(true)
    expect(isAutoLookDue(look, window, 'Amsterdam', ['techno', 'jazz'], new Date('2026-12-17T08:00:00Z'), 'Europe/Amsterdam')).toBe(true)
    expect(isAutoLookDue(look, window, 'amsterdam', ['TECHNO'], new Date('2026-12-17T08:00:00Z'), 'Europe/Amsterdam')).toBe(false)
  })
})

describe('city and interest helpers', () => {
  it('cleans city names and toggles/adds chips cleanly', () => {
    expect(cleanCity('  Berlin  \n ')).toBe('Berlin')
    expect(toggleInterest(['techno'], 'jazz')).toEqual(['techno', 'jazz'])
    expect(toggleInterest(['techno', 'jazz'], 'TECHNO')).toEqual(['jazz'])
    expect(addCustomInterests(['techno'], 'garage, dub techno, Techno')).toEqual(['techno', 'garage', 'dub techno'])
  })
})

describe('visibleEvents, safeEventLink, and eventTaskInput', () => {
  it('allows only https:// event links', () => {
    expect(safeEventLink('https://ra.co/events/1')).toBe('https://ra.co/events/1')
    expect(safeEventLink('http://ra.co/events/1')).toBeNull()
    expect(safeEventLink('javascript:alert(1)')).toBeNull()
    expect(safeEventLink('https://localhost/test')).toBeNull()
  })

  it('filters dismissed, past, wrong-category, wrong-city, and unsafe events, and sorts by day/time', () => {
    const list = [
      sampleEvent({ id: 'sat-late', starts_on: '2026-12-19', start_time: '23:30' }),
      sampleEvent({ id: 'sat-early', starts_on: '2026-12-19', start_time: '20:00' }),
      sampleEvent({ id: 'sat-notime', starts_on: '2026-12-19', start_time: null }),
      sampleEvent({ id: 'past-fri', starts_on: '2026-12-18', start_time: '22:00' }),
      sampleEvent({ id: 'dismissed', starts_on: '2026-12-19', decision: 'dismissed' }),
      sampleEvent({ id: 'culture', starts_on: '2026-12-19', category: 'culture' }),
      sampleEvent({ id: 'other-city', starts_on: '2026-12-19', city: 'Berlin' }),
      sampleEvent({ id: 'bad-link', starts_on: '2026-12-19', link: 'http://insecure.example/x' }),
    ]
    const shown = visibleEvents(list, 'parties', '2026-12-19', 'Amsterdam')
    expect(shown.map((e) => e.id)).toEqual(['sat-early', 'sat-late', 'sat-notime'])
  })

  it('turns a saved event into a buy-tickets to-do due the day before, with details and the link', () => {
    const task = eventTaskInput(sampleEvent(), '2026-12-14')
    expect(task).toEqual({
      title: 'Buy tickets: Shelter Friday',
      dueOn: '2026-12-17',
      body: 'Shelter · Fri 18 Dec · 23:00 · €22',
      url: 'https://ra.co/events/123456',
    })
    expect(eventTaskInput(sampleEvent({ price: 'Free entry' })).title).toBe('Get tickets: Shelter Friday')
    expect(eventTaskInput(sampleEvent({ price: null, start_time: null })).body).toBe('Shelter · Fri 18 Dec')
  })

  it('sums up the Today card', () => {
    expect(weekendTileSummary(1, 0, 0)).toBe('1 saved')
    expect(weekendTileSummary(2, 1, 2)).toBe('2 saved · 1 ticket to get')
    expect(weekendTileSummary(3, 2, 3)).toBe('3 saved · 2 tickets to get')
    expect(weekendTileSummary(2, 0, 2)).toBe('2 saved · tickets sorted')
  })

  it('never makes the ticket to-do due before today', () => {
    expect(ticketDueOn('2026-12-19', '2026-12-14')).toBe('2026-12-18')
    expect(ticketDueOn('2026-12-19', '2026-12-18')).toBe('2026-12-18')
    expect(ticketDueOn('2026-12-19', '2026-12-19')).toBe('2026-12-19')
    expect(ticketDueOn('2026-12-19')).toBe('2026-12-18')
  })

  it('lists saved events from both lists by day for the Overview', () => {
    const list = [
      sampleEvent({ id: 'sun', starts_on: '2026-12-20', start_time: '15:00', decision: 'saved', category: 'culture' }),
      sampleEvent({ id: 'sat-late', starts_on: '2026-12-19', start_time: '23:30', decision: 'saved' }),
      sampleEvent({ id: 'sat-early', starts_on: '2026-12-19', start_time: '11:00', decision: 'saved', category: 'culture', city: 'Berlin' }),
      sampleEvent({ id: 'not-saved', starts_on: '2026-12-19', decision: 'new' }),
      sampleEvent({ id: 'hidden', starts_on: '2026-12-19', decision: 'dismissed' }),
      sampleEvent({ id: 'past', starts_on: '2026-12-18', decision: 'saved' }),
      sampleEvent({ id: 'bad-link', starts_on: '2026-12-19', decision: 'saved', link: 'http://insecure.example/x' }),
    ]
    const days = savedByDay(list, '2026-12-19')
    expect(days.map((d) => [d.day, d.events.map((e) => e.id)])).toEqual([
      ['2026-12-19', ['sat-early', 'sat-late']],
      ['2026-12-20', ['sun']],
    ])
    expect(savedByDay([], '2026-12-19')).toEqual([])
  })

  it('formats dates, hosts, and responses cleanly', () => {
    expect(formatWeekendRange('2026-12-18', '2026-12-20')).toBe('Fri 18 – Sun 20 Dec')
    expect(formatWeekendRange('2026-01-30', '2026-02-01')).toBe('Fri 30 Jan – Sun 1 Feb')
    expect(formatEventWhen('2026-12-19', '22:00')).toBe('Sat 19 Dec · 22:00')
    expect(formatEventWhen('2026-12-19', null)).toBe('Sat 19 Dec')
    expect(eventHost('https://www.stedelijk.nl/en/exhibitions')).toBe('stedelijk.nl')
    expect(formatLookedAt('2026-12-17T08:00:00Z', new Date('2026-12-17T08:15:00Z'))).toBe('Updated 15m ago')

    const parsed = readWeekendResponse({
      status: 'ok',
      weekend_start: '2026-12-18',
      events: [sampleEvent(), sampleEvent({ id: 'bad', link: 'http://no-tls.example' })],
      looks: [
        { weekend_start: '2026-12-18', category: 'parties', city: 'Amsterdam', interests: ['techno'], looked_at: '2026-12-17T08:00:00Z' },
      ],
      looked: ['parties'],
    })
    expect(parsed?.events).toHaveLength(1)
    expect(parsed?.looked).toEqual(['parties'])
  })
})
