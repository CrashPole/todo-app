// Journal: the pure parts. Entries are private: nothing here touches the network, and
// only the "sort this into tasks" button (in the store) ever copies one entry out.
import type { DateOnly, JournalForm, JournalRow } from '@kuteos/core'

export const JOURNAL_FORMS: readonly JournalForm[] = ['diary', 'affirmations', 'story', 'free']
export const FORM_LABELS: Record<JournalForm, string> = {
  diary: 'Diary',
  affirmations: 'Affirmations',
  story: 'Short story',
  free: 'Free write',
}
export const MAX_TITLE = 200
export const MAX_BODY = 50000
/** The habit log source and the days of entries kept in memory. */
export const JOURNAL_SOURCE = 'journal'
export const JOURNAL_DAYS = 800

/** A small built-in list of prompts per form. */
export const PROMPTS: Record<JournalForm, readonly string[]> = {
  diary: [
    'What was the best moment of today?',
    'What took more energy than it should have?',
    'What did I learn today?',
    'Who did I spend time with, and how did it feel?',
    'What am I carrying into tomorrow?',
    'What surprised me today?',
    'What would I do differently if I could replay today?',
  ],
  affirmations: [
    'I am enough as I am today.',
    'I take one small step, and that counts.',
    'I choose where my attention goes.',
    'I can do hard things, calmly.',
    'I let go of what I cannot control.',
    'I am allowed to rest.',
    'I am becoming who I want to be.',
  ],
  story: [
    'A stranger leaves a key on your doorstep.',
    'The last train of the night stops somewhere it should not.',
    'Two people meet again after twenty years.',
    'A lighthouse keeper receives a letter.',
    'The town wakes up and every clock is wrong.',
    'Someone finds a door that was never in the house.',
    'A small lie grows bigger than the person who told it.',
  ],
  free: [
    'Write without stopping for five minutes.',
    'Begin with: right now I notice...',
    'Describe the room you are in, then the one you wish you were in.',
    'Write down what is on your mind, unedited.',
    'Begin with: I keep coming back to...',
    'Write a letter you will not send.',
    'Begin with: what I want more of is...',
  ],
}

/** Days since 1970-01-01 of a date (UTC, so no time zone or daylight saving effects). */
function dayNumber(date: DateOnly): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000)
}

/** The prompt of the day for a form: the same on every device that day, a different one the next. */
export function promptOfDay(form: JournalForm, date: DateOnly): string {
  const list = PROMPTS[form]
  const n = dayNumber(date)
  return list[((n % list.length) + list.length) % list.length]
}

/** Words in a text: runs of non-space characters. */
export function wordCount(text: string): number {
  const m = text.match(/\S+/g)
  return m ? m.length : 0
}

/** The cleaned fields of an entry, or null when there is nothing to save. */
export function cleanEntry(input: { title: string; body: string; prompt: string | null }): {
  title: string | null
  body: string
  prompt: string | null
  word_count: number
} | null {
  const body = input.body.trim().slice(0, MAX_BODY)
  if (!body) return null
  const title = input.title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE).trim()
  return { title: title || null, body, prompt: input.prompt?.trim() || null, word_count: wordCount(body) }
}

/** The text of one entry as a dump, for "sort this into tasks". */
export function entryAsDump(entry: Pick<JournalRow, 'title' | 'body'>): string {
  return entry.title ? `${entry.title}\n\n${entry.body}` : entry.body
}

/** Whether `value` is a journal form. */
export const isForm = (value: unknown): value is JournalForm => JOURNAL_FORMS.includes(value as JournalForm)

// --- the local draft: per user, like the dump draft ------------------------------------

export interface JournalDraft {
  form: JournalForm
  title: string
  body: string
}

export const journalDraftKey = (userId: string) => `kuteos.journal.draft.${userId}`

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function loadJournalDraft(store: Store, userId: string): JournalDraft | null {
  try {
    const raw = store.getItem(journalDraftKey(userId))
    if (!raw) return null
    const d = JSON.parse(raw) as Partial<JournalDraft>
    if (!isForm(d.form)) return null
    const draft = { form: d.form, title: typeof d.title === 'string' ? d.title : '', body: typeof d.body === 'string' ? d.body : '' }
    return draft.title || draft.body ? draft : null
  } catch {
    return null
  }
}

/** Keeps the draft, or forgets it when it is empty. */
export function saveJournalDraft(store: Store, userId: string, draft: JournalDraft): void {
  if (draft.title || draft.body) store.setItem(journalDraftKey(userId), JSON.stringify(draft))
  else store.removeItem(journalDraftKey(userId))
}

// --- the list ---------------------------------------------------------------------------

/** Entries of one form (or all), newest first (by day, then by creation). */
export function filterEntries(entries: readonly JournalRow[], form: JournalForm | 'all'): JournalRow[] {
  return entries
    .filter((e) => form === 'all' || e.form === form)
    .sort((a, b) =>
      a.local_date === b.local_date
        ? a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0
        : a.local_date < b.local_date ? 1 : -1,
    )
}

export interface JournalMonth {
  /** "2026-12". */
  month: string
  entries: JournalRow[]
}

/** Entries (already newest first) grouped by calendar month, newest month first. */
export function groupByMonth(entries: readonly JournalRow[]): JournalMonth[] {
  const out: JournalMonth[] = []
  for (const entry of entries) {
    const month = entry.local_date.slice(0, 7)
    const last = out[out.length - 1]
    if (last && last.month === month) last.entries.push(entry)
    else out.push({ month, entries: [entry] })
  }
  return out
}

/** "December 2026". */
export function monthLabel(month: string): string {
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** Words written in the month `today` falls in. */
export function wordsThisMonth(entries: readonly Pick<JournalRow, 'local_date' | 'word_count'>[], today: DateOnly): number {
  const month = today.slice(0, 7)
  return entries.reduce((sum, e) => (e.local_date.startsWith(month) ? sum + e.word_count : sum), 0)
}

/** Entries as habit-log-like days, for the streak when the Journal habit is missing. */
export const entryDays = (entries: readonly Pick<JournalRow, 'local_date'>[]) =>
  entries.map((e) => ({ local_date: e.local_date, value: 1, source: JOURNAL_SOURCE }))

/** The first entry made on a day (the one the habit log points at), or null. */
export function firstOfDay(entries: readonly JournalRow[], date: DateOnly): JournalRow | null {
  const day = entries.filter((e) => e.local_date === date)
  if (!day.length) return null
  return day.reduce((a, b) => (b.created_at < a.created_at ? b : a))
}

// --- a prompt handed over from elsewhere (the weekly review) ----------------------------
// Only the prompt travels, and only on this device: it is one of the app's own prompts, not
// anything the owner wrote. It holds for the day it was handed over and is gone after saving.

export interface HandedPrompt {
  prompt: string
  form: JournalForm
}

export const handedPromptKey = (userId: string) => `kuteos.journal.prompt.${userId}`

/** Opens the next new entry with this prompt (and form), on `date` only. */
export function handPrompt(store: Store, userId: string, prompt: string, form: JournalForm, date: DateOnly): void {
  try {
    store.setItem(handedPromptKey(userId), JSON.stringify({ prompt: prompt.slice(0, MAX_TITLE), form, date }))
  } catch {
    // Private mode: the journal just opens with the prompt of the day.
  }
}

/** The prompt handed over for `today`, or null. */
export function handedPrompt(store: Store, userId: string, today: DateOnly): HandedPrompt | null {
  try {
    const raw = store.getItem(handedPromptKey(userId))
    if (!raw) return null
    const d = JSON.parse(raw) as { prompt?: unknown; form?: unknown; date?: unknown }
    if (d.date !== today || typeof d.prompt !== 'string' || !d.prompt.trim() || !isForm(d.form)) return null
    return { prompt: d.prompt.trim(), form: d.form }
  } catch {
    return null
  }
}

export function clearHandedPrompt(store: Store, userId: string): void {
  try {
    store.removeItem(handedPromptKey(userId))
  } catch {
    // Nothing to clear.
  }
}
