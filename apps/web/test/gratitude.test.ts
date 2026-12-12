import type { GratitudeRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { cleanLines, entryDays, groupByWeek, inputsFor, pickOlder, sameLines, weekLabel } from '../src/lib/gratitude.ts'

const entry = (local_date: string, lines = ['x']): GratitudeRow => ({
  id: local_date,
  user_id: 'u',
  local_date,
  lines,
  created_at: '',
  updated_at: '',
})

describe('cleanLines', () => {
  it('trims, drops empty lines and keeps three', () => {
    expect(cleanLines(['  Coffee  ', '', '   ', 'A walk', 'Sun', 'Fourth'])).toEqual(['Coffee', 'A walk', 'Sun'])
  })
  it('cuts a line to 280 characters', () => {
    expect(cleanLines(['x'.repeat(400)])[0]).toHaveLength(280)
  })
  it('returns nothing when everything is blank', () => {
    expect(cleanLines(['', ' '])).toEqual([])
  })
})

describe('inputsFor and sameLines', () => {
  it('pads to three boxes', () => {
    expect(inputsFor(null)).toEqual(['', '', ''])
    expect(inputsFor({ lines: ['a'] })).toEqual(['a', '', ''])
  })
  it('compares lines', () => {
    expect(sameLines(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(sameLines(['a'], ['a', 'b'])).toBe(false)
    expect(sameLines(['a', 'c'], ['a', 'b'])).toBe(false)
  })
})

describe('groupByWeek', () => {
  it('groups by Monday, newest week and day first', () => {
    // 2026-12-14 is a Monday.
    const weeks = groupByWeek([entry('2026-12-06'), entry('2026-12-14'), entry('2026-12-08'), entry('2026-12-20')])
    expect(weeks.map((w) => w.start)).toEqual(['2026-12-14', '2026-12-07', '2026-11-30'])
    expect(weeks[0].entries.map((e) => e.local_date)).toEqual(['2026-12-20', '2026-12-14'])
  })
  it('is empty for no entries', () => {
    expect(groupByWeek([])).toEqual([])
  })
})

describe('weekLabel', () => {
  it('names this week, last week and older ones', () => {
    expect(weekLabel('2026-12-07', '2026-12-12')).toBe('This week')
    expect(weekLabel('2026-11-30', '2026-12-12')).toBe('Last week')
    expect(weekLabel('2026-11-23', '2026-12-12')).toBe('Week of 23 Nov')
  })
})

describe('pickOlder', () => {
  it('picks only from before this week', () => {
    const list = [entry('2026-12-10'), entry('2026-12-01'), entry('2026-11-20')]
    expect(pickOlder(list, '2026-12-12', () => 0)?.local_date).toBe('2026-12-01')
    expect(pickOlder(list, '2026-12-12', () => 0.99)?.local_date).toBe('2026-11-20')
  })
  it('is null when nothing is old enough', () => {
    expect(pickOlder([entry('2026-12-10')], '2026-12-12')).toBeNull()
  })
})

describe('entryDays', () => {
  it('turns entries into habit-log-like days', () => {
    expect(entryDays([entry('2026-12-10')])).toEqual([{ local_date: '2026-12-10', value: 1, source: 'gratitude' }])
  })
})
