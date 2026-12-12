import type { JournalRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  cleanEntry,
  entryAsDump,
  entryDays,
  filterEntries,
  firstOfDay,
  groupByMonth,
  JOURNAL_FORMS,
  journalDraftKey,
  loadJournalDraft,
  monthLabel,
  promptOfDay,
  PROMPTS,
  saveJournalDraft,
  wordCount,
  wordsThisMonth,
} from '../src/lib/journal.ts'

const entry = (local_date: string, over: Partial<JournalRow> = {}): JournalRow => ({
  id: `${local_date}-${over.created_at ?? ''}`,
  user_id: 'u',
  local_date,
  form: 'diary',
  title: null,
  body: 'a b c',
  prompt: null,
  word_count: 3,
  created_at: `${local_date}T10:00:00Z`,
  updated_at: '',
  ...over,
})

const memory = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

describe('promptOfDay', () => {
  it('is the same for a form and day, and changes the next day', () => {
    for (const form of JOURNAL_FORMS) {
      expect(promptOfDay(form, '2026-12-12')).toBe(promptOfDay(form, '2026-12-12'))
      expect(promptOfDay(form, '2026-12-12')).not.toBe(promptOfDay(form, '2026-12-13'))
      expect(PROMPTS[form]).toContain(promptOfDay(form, '2026-12-12'))
    }
  })
  it('works before 1970 and cycles through the list', () => {
    expect(PROMPTS.diary).toContain(promptOfDay('diary', '1960-03-01'))
    const n = PROMPTS.story.length
    expect(promptOfDay('story', '2026-01-01')).toBe(promptOfDay('story', new Date(Date.parse('2026-01-01') + n * 86_400_000).toISOString().slice(0, 10)))
  })
})

describe('wordCount and cleanEntry', () => {
  it('counts words across spaces and new lines', () => {
    expect(wordCount('')).toBe(0)
    expect(wordCount('  \n ')).toBe(0)
    expect(wordCount('one  two\nthree\tfour')).toBe(4)
  })
  it('trims, nulls an empty title and counts', () => {
    expect(cleanEntry({ title: '  ', body: '  hello world \n', prompt: '' })).toEqual({
      title: null,
      body: 'hello world',
      prompt: null,
      word_count: 2,
    })
    expect(cleanEntry({ title: ' A   day ', body: 'x', prompt: 'P' })).toMatchObject({ title: 'A day', prompt: 'P' })
  })
  it('refuses an empty body and caps the lengths', () => {
    expect(cleanEntry({ title: 't', body: '   ', prompt: null })).toBeNull()
    expect(cleanEntry({ title: 't'.repeat(300), body: 'x'.repeat(60000), prompt: null })).toMatchObject({
      word_count: 1,
    })
    expect(cleanEntry({ title: 't'.repeat(300), body: 'x', prompt: null })?.title).toHaveLength(200)
    expect(cleanEntry({ title: '', body: 'x'.repeat(60000), prompt: null })?.body).toHaveLength(50000)
  })
})

describe('entryAsDump', () => {
  it('puts the title above the body', () => {
    expect(entryAsDump({ title: 'T', body: 'B' })).toBe('T\n\nB')
    expect(entryAsDump({ title: null, body: 'B' })).toBe('B')
  })
})

describe('draft', () => {
  it('is kept per user and forgotten when empty', () => {
    const store = memory()
    saveJournalDraft(store, 'a', { form: 'story', title: 'T', body: 'text' })
    expect(journalDraftKey('a')).not.toBe(journalDraftKey('b'))
    expect(loadJournalDraft(store, 'a')).toEqual({ form: 'story', title: 'T', body: 'text' })
    expect(loadJournalDraft(store, 'b')).toBeNull()
    saveJournalDraft(store, 'a', { form: 'story', title: '', body: '' })
    expect(loadJournalDraft(store, 'a')).toBeNull()
  })
  it('ignores a damaged draft', () => {
    const store = memory()
    store.setItem(journalDraftKey('a'), '{nope')
    expect(loadJournalDraft(store, 'a')).toBeNull()
    store.setItem(journalDraftKey('a'), JSON.stringify({ form: 'poem', body: 'x' }))
    expect(loadJournalDraft(store, 'a')).toBeNull()
  })
})

describe('list helpers', () => {
  const entries = [
    entry('2026-11-30', { form: 'free', word_count: 10 }),
    entry('2026-12-12', { created_at: '2026-12-12T08:00:00Z', word_count: 5 }),
    entry('2026-12-12', { created_at: '2026-12-12T20:00:00Z', form: 'story', word_count: 7 }),
    entry('2026-12-01', { word_count: 2 }),
  ]
  it('sorts newest first and filters by form', () => {
    const all = filterEntries(entries, 'all')
    expect(all.map((e) => e.created_at)).toEqual([
      '2026-12-12T20:00:00Z',
      '2026-12-12T08:00:00Z',
      '2026-12-01T10:00:00Z',
      '2026-11-30T10:00:00Z',
    ])
    expect(filterEntries(entries, 'story')).toHaveLength(1)
    expect(filterEntries(entries, 'affirmations')).toEqual([])
  })
  it('groups by month, newest first', () => {
    const groups = groupByMonth(filterEntries(entries, 'all'))
    expect(groups.map((g) => [g.month, g.entries.length])).toEqual([['2026-12', 3], ['2026-11', 1]])
    expect(monthLabel('2026-12')).toBe('December 2026')
  })
  it('adds up words this month only', () => {
    expect(wordsThisMonth(entries, '2026-12-15')).toBe(14)
    expect(wordsThisMonth(entries, '2026-11-02')).toBe(10)
    expect(wordsThisMonth([], '2026-12-15')).toBe(0)
  })
  it('finds the first entry of a day and gives log-like days', () => {
    expect(firstOfDay(entries, '2026-12-12')?.created_at).toBe('2026-12-12T08:00:00Z')
    expect(firstOfDay(entries, '2026-12-13')).toBeNull()
    expect(entryDays(entries)[0]).toEqual({ local_date: '2026-11-30', value: 1, source: 'journal' })
  })
})
