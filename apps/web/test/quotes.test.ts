import type { ItemRow } from '@kuteos/core'
import { addDays } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  dayRandom,
  isFavourite,
  parseQuote,
  quoteCredit,
  quoteFields,
  quoteOfTheDay,
  quoteText,
  sortQuotes,
  unquote,
} from '../src/lib/quotes.ts'

describe('parseQuote', () => {
  it('reads "text — Author" with the usual dashes', () => {
    expect(parseQuote('The obstacle is the way — Marcus Aurelius')).toEqual({
      text: 'The obstacle is the way',
      author: 'Marcus Aurelius',
      source: null,
    })
    expect(parseQuote('“Less, but better.” – Dieter Rams').author).toBe('Dieter Rams')
    expect(parseQuote('“Less, but better.” – Dieter Rams').text).toBe('Less, but better.')
    expect(parseQuote('Stay hungry, stay foolish. - Steve Jobs').author).toBe('Steve Jobs')
    expect(parseQuote('Stay hungry―Stewart Brand').author).toBe('Stewart Brand')
    expect(parseQuote('Be here now ~ Ram Dass').author).toBe('Ram Dass')
    expect(parseQuote('Be here now -- Ram Dass').author).toBe('Ram Dass')
  })

  it('splits a source after a comma or in brackets', () => {
    expect(parseQuote('"We suffer more often in imagination than in reality." — Seneca, Letters from a Stoic')).toEqual({
      text: 'We suffer more often in imagination than in reality.',
      author: 'Seneca',
      source: 'Letters from a Stoic',
    })
    expect(parseQuote('Waste no more time — Marcus Aurelius (*Meditations*)')).toEqual({
      text: 'Waste no more time',
      author: 'Marcus Aurelius',
      source: 'Meditations',
    })
  })

  it('takes the attribution from its own line', () => {
    expect(parseQuote('Done is better than perfect.\n- Sheryl Sandberg')).toEqual({
      text: 'Done is better than perfect.',
      author: 'Sheryl Sandberg',
      source: null,
    })
    expect(parseQuote('Line one\nline two\r\n— Anon')).toEqual({ text: 'Line one\nline two', author: 'Anon', source: null })
  })

  it('reads a closing quotation mark followed by a name', () => {
    expect(parseQuote('“The obstacle is the way” Marcus Aurelius')).toEqual({
      text: 'The obstacle is the way',
      author: 'Marcus Aurelius',
      source: null,
    })
  })

  it('keeps text with no author whole, and never splits inside the words', () => {
    expect(parseQuote('  "Simplicity is the ultimate sophistication."  ')).toEqual({
      text: 'Simplicity is the ultimate sophistication.',
      author: null,
      source: null,
    })
    expect(parseQuote('A well-known saying')).toEqual({ text: 'A well-known saying', author: null, source: null })
    // After the dash comes more sentence, not a name.
    expect(parseQuote('The sun — the moon, and the stars').author).toBeNull()
    expect(parseQuote('The sun — the moon, and the stars').text).toBe('The sun — the moon, and the stars')
    expect(parseQuote('Keep going — even when it is hard and nobody is watching you at all').author).toBeNull()
  })

  it('uses the last dash that starts an attribution', () => {
    expect(parseQuote('Work - life - balance is a myth — Jane Doe')).toEqual({
      text: 'Work - life - balance is a myth',
      author: 'Jane Doe',
      source: null,
    })
  })

  it('returns empty text for empty input', () => {
    expect(parseQuote('   ')).toEqual({ text: '', author: null, source: null })
  })

  it('unquotes only a matching pair around the whole text', () => {
    expect(unquote('"hi"')).toBe('hi')
    expect(unquote('«bonjour»')).toBe('bonjour')
    expect(unquote('"hi')).toBe('"hi')
    expect(unquote('he said "hi"')).toBe('he said "hi"')
  })
})

describe('quoteFields and display', () => {
  it('puts a short quote in the title and a long one in the body', () => {
    expect(quoteFields('The obstacle is the way')).toEqual({ title: 'The obstacle is the way', body: null })
    const long =
      'It is not that we have a short time to live, but that we waste a lot of it. Life is long enough, if it were all well invested.'
    expect(quoteFields(long)).toEqual({ title: 'It is not that we have a short…', body: long })
  })

  it('reads the full words back, the credit and the favourite flag', () => {
    const long = quoteFields('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen')
    expect(quoteText(long)).toBe('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen')
    expect(quoteText({ title: 'Short', body: null })).toBe('Short')
    expect(quoteCredit({ data: { author: 'Seneca', source: ' Letters ' } })).toBe('Seneca · Letters')
    expect(quoteCredit({ data: { author: '', source: null } })).toBeNull()
    expect(isFavourite({ data: { favourite: true } })).toBe(true)
    expect(isFavourite({ data: {} })).toBe(false)
  })

  it('sorts favourites first, then newest', () => {
    const rows = [
      { id: 'a', data: {}, created_at: '2026-12-01T00:00:00Z' },
      { id: 'b', data: { favourite: true }, created_at: '2026-11-01T00:00:00Z' },
      { id: 'c', data: {}, created_at: '2026-12-05T00:00:00Z' },
    ]
    expect(sortQuotes(rows).map((r) => r.id)).toEqual(['b', 'c', 'a'])
  })
})

describe('quoteOfTheDay', () => {
  const TODAY = '2026-12-12'
  const quote = (id: string, over: Partial<ItemRow> = {}): ItemRow => ({
    id,
    user_id: 'u',
    capture_id: null,
    kind: 'quote',
    title: `Quote ${id}`,
    body: null,
    category_id: null,
    status: 'saved',
    due_on: null,
    person: null,
    priority: 'normal',
    data: {},
    reviewed: true,
    pinned: false,
    created_at: '2026-01-01T10:00:00Z',
    updated_at: '2026-01-01T10:00:00Z',
    done_at: null,
    ...over,
  })
  const five = ['q1', 'q2', 'q3', 'q4', 'q5'].map((id) => quote(id))
  const year = (items: ItemRow[]) =>
    Array.from({ length: 365 }, (_, i) => quoteOfTheDay(items, addDays(TODAY, i), 'Europe/London')?.id)

  it('is null with no saved quotes, and skips archived ones and other kinds', () => {
    expect(quoteOfTheDay([], TODAY, 'UTC')).toBeNull()
    expect(quoteOfTheDay([quote('a', { status: 'archived' }), quote('b', { kind: 'note' })], TODAY, 'UTC')).toBeNull()
    expect(quoteOfTheDay([quote('a', { status: 'archived' }), quote('c')], TODAY, 'UTC')?.id).toBe('c')
  })

  it('gives the same pick for the same day whatever order the quotes come in', () => {
    const pick = quoteOfTheDay(five, TODAY, 'Europe/London')
    expect(pick).not.toBeNull()
    expect(quoteOfTheDay([...five].reverse(), TODAY, 'Europe/London')?.id).toBe(pick?.id)
    expect(quoteOfTheDay(five, TODAY, 'Europe/London')?.id).toBe(pick?.id)
  })

  it('changes from day to day and rarely repeats yesterday', () => {
    const picks = year(five)
    expect(new Set(picks).size).toBe(5)
    const repeats = picks.filter((id, i) => i > 0 && id === picks[i - 1]).length
    expect(repeats).toBeLessThan(365 * 0.05)
  })

  it('shows every quote regularly, the least recently shown ones soon', () => {
    const picks = year(five)
    for (const q of five) {
      const count = picks.filter((id) => id === q.id).length
      expect(count).toBeGreaterThan(40)
    }
    // No quote waits more than a few weeks.
    for (const q of five) {
      let gap = 0
      let longest = 0
      for (const id of picks) {
        gap = id === q.id ? 0 : gap + 1
        longest = Math.max(longest, gap)
      }
      expect(longest).toBeLessThan(30)
    }
  })

  it('picks favourites more often', () => {
    const items = five.map((q) => (q.id === 'q3' ? { ...q, data: { favourite: true } } : q))
    const picks = year(items)
    const fav = picks.filter((id) => id === 'q3').length
    const others = picks.filter((id) => id !== 'q3').length / 4
    expect(fav).toBeGreaterThan(others * 1.4)
  })

  it("doesn't change today's pick when a quote is added today", () => {
    const before = quoteOfTheDay(five, TODAY, 'Europe/London')
    const added = quote('q0', { created_at: `${TODAY}T09:00:00Z` })
    expect(quoteOfTheDay([...five, added], TODAY, 'Europe/London')?.id).toBe(before?.id)
    // ...but a first quote shows straight away.
    expect(quoteOfTheDay([added], TODAY, 'Europe/London')?.id).toBe('q0')
  })

  it('counts the day a quote was added in the owner time zone', () => {
    // 23:30 UTC on the 11th is already the 12th in Istanbul: added "today" there.
    const late = quote('q0', { created_at: '2026-12-11T23:30:00Z' })
    expect(quoteOfTheDay([quote('q9', { created_at: '2026-12-01T00:00:00Z' }), late], TODAY, 'Europe/Istanbul')?.id).toBe('q9')
  })

  it('draws a fixed number in [0, 1) per day', () => {
    for (let d = -5; d < 2000; d += 37) {
      const r = dayRandom(d)
      expect(r).toBeGreaterThanOrEqual(0)
      expect(r).toBeLessThan(1)
      expect(dayRandom(d)).toBe(r)
    }
  })
})
