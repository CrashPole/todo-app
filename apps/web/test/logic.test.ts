import type { CaptureRow, CategoryRow, ItemRow } from '@kuteos/core'
import { getKind } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  activeCategories,
  captureState,
  categoryKey,
  correctionEvents,
  daysBetween,
  donePatch,
  dumpCount,
  dueLabel,
  dumpLink,
  groupByKind,
  isAudioOnly,
  retryLabel,
  isOlderCapture,
  isDone,
  itemUrl,
  jobColumns,
  jobStage,
  keepOlderPages,
  kindPatch,
  linkHost,
  localDate,
  NEXT_UP_TARGET,
  nextJobStage,
  nextUpItems,
  nowItems,
  inTaskLists,
  isUrgent,
  keepPatch,
  todoSections,
  oldestCapture,
  olderLeft,
  olderThanFilter,
  readingGroups,
  readingStatus,
  statusPatch,
  transcriptPatch,
  UNFILED,
  waitingNote,
} from '../src/lib/logic.ts'

const TODAY = '2026-12-09' // a Wednesday
let n = 0

function item(over: Partial<ItemRow> = {}): ItemRow {
  n++
  return {
    id: `item-${n}`,
    user_id: 'u',
    capture_id: null,
    kind: 'task',
    title: `Item ${n}`,
    body: null,
    category_id: null,
    status: 'open',
    due_on: null,
    person: null,
    priority: 'normal',
    data: {},
    reviewed: true,
    pinned: false,
    created_at: `2026-12-0${(n % 9) + 1}T10:00:00.000Z`,
    updated_at: '2026-12-01T10:00:00.000Z',
    done_at: null,
    ...over,
  }
}

function category(over: Partial<CategoryRow> = {}): CategoryRow {
  n++
  return {
    id: `cat-${n}`,
    user_id: 'u',
    name: `Category ${n}`,
    colour: null,
    icon: null,
    scope: 'life',
    status: 'active',
    sort: 0,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    ...over,
  }
}

describe('dates', () => {
  it('counts days between calendar dates', () => {
    expect(daysBetween(TODAY, '2026-12-10')).toBe(1)
    expect(daysBetween(TODAY, '2026-12-02')).toBe(-7)
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1)
  })

  it('formats local dates', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05')
  })

  it('labels due dates calmly', () => {
    expect(dueLabel(TODAY, TODAY)).toEqual({ text: 'Today', tone: 'today' })
    expect(dueLabel('2026-12-10', TODAY)).toEqual({ text: 'Tomorrow', tone: 'soon' })
    expect(dueLabel('2026-12-11', TODAY)).toEqual({ text: 'Fri', tone: 'soon' })
    expect(dueLabel('2026-12-20', TODAY)).toEqual({ text: '20 Dec', tone: 'later' })
    expect(dueLabel('2027-01-20', TODAY)).toEqual({ text: '20 Jan 2027', tone: 'later' })
    expect(dueLabel('2026-12-08', TODAY)).toEqual({ text: 'from yesterday', tone: 'past' })
    expect(dueLabel('2026-12-07', TODAY)).toEqual({ text: 'from Mon', tone: 'past' })
    expect(dueLabel('2026-11-20', TODAY)).toEqual({ text: 'from 20 Nov', tone: 'past' })
  })
})

describe('Now view', () => {
  it('shows pinned, due-soon and high-priority open items only', () => {
    const pinned = item({ pinned: true })
    const dueSoon = item({ due_on: '2026-12-12' })
    const high = item({ priority: 'high' })
    const plain = item()
    const dueLater = item({ due_on: '2026-12-30' })
    const doneTask = item({ due_on: TODAY, status: 'done' })
    const archivedNote = item({ kind: 'note', status: 'archived', pinned: true })
    const unreviewed = item({ kind: 'idea', status: 'new', due_on: TODAY, reviewed: false })
    const { items, more } = nowItems(
      [plain, dueLater, doneTask, archivedNote, unreviewed, high, dueSoon, pinned],
      TODAY,
    )
    expect(items.map((i) => i.id)).toEqual([pinned.id, dueSoon.id, high.id])
    expect(more).toBe(0)
  })

  it('puts today first, then nearby days either side, and long-overdue items last', () => {
    const longAgo = item({ due_on: '2026-11-01' })
    const yesterday = item({ due_on: '2026-12-08' })
    const today = item({ due_on: TODAY })
    const inThreeDays = item({ due_on: '2026-12-12' })
    const high = item({ priority: 'high' })
    const { items } = nowItems([longAgo, inThreeDays, high, yesterday, today], TODAY)
    expect(items.map((i) => i.id)).toEqual([today.id, yesterday.id, inThreeDays.id, high.id, longAgo.id])
  })

  it('shows about seven and counts the rest', () => {
    const many = Array.from({ length: 10 }, () => item({ priority: 'high' }))
    const { items, more } = nowItems(many, TODAY)
    expect(items).toHaveLength(7)
    expect(more).toBe(3)
  })
})

describe('Next up', () => {
  const at = (day: number) => `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`

  it('is empty when there is nothing to suggest, or Now is already full', () => {
    expect(nextUpItems([], [])).toEqual([])
    const tasks = Array.from({ length: 3 }, () => item())
    const full = Array.from({ length: NEXT_UP_TARGET }, () => item({ priority: 'high' }))
    expect(nextUpItems([...tasks, ...full], full)).toEqual([])
  })

  it('tops Now up to the target, oldest first', () => {
    const pinned = item({ pinned: true })
    const newest = item({ created_at: at(20) })
    const oldest = item({ created_at: at(1) })
    const middle = item({ created_at: at(10) })
    const second = item({ created_at: at(5) })
    const all = [pinned, newest, oldest, middle, second]
    const { items: shown } = nowItems(all, TODAY)
    expect(shown.map((i) => i.id)).toEqual([pinned.id])
    const next = nextUpItems(all, shown)
    expect(next.map((i) => i.id)).toEqual([oldest.id, second.id, middle.id, newest.id])
    expect(shown.length + next.length).toBe(NEXT_UP_TARGET)
  })

  it('fills only the room left', () => {
    const shown = [item({ pinned: true }), item({ priority: 'high' }), item({ due_on: TODAY })]
    const tasks = [item({ created_at: at(3) }), item({ created_at: at(1) }), item({ created_at: at(2) })]
    const next = nextUpItems([...shown, ...tasks], shown)
    expect(next.map((i) => i.id)).toEqual([tasks[1]!.id, tasks[2]!.id])
  })

  it('takes only open, reviewed, normal-priority tasks not already shown', () => {
    const keep = item()
    const shownTask = item({ pinned: true })
    const excluded = [
      item({ status: 'done' }),
      item({ status: 'dropped' }),
      item({ kind: 'note', status: 'open' }),
      item({ kind: 'note', status: 'archived' }),
      item({ kind: 'idea', status: 'new', reviewed: false }),
      item({ priority: 'low' }),
      item({ priority: 'high' }),
    ]
    const next = nextUpItems([keep, shownTask, ...excluded], [shownTask])
    expect(next.map((i) => i.id)).toEqual([keep.id])
  })
})

describe('done', () => {
  it("uses the kind's first finished status and sets done_at", () => {
    const now = new Date('2026-12-09T12:00:00Z')
    expect(donePatch(item(), true, now)).toEqual({ status: 'done', done_at: now.toISOString() })
    expect(donePatch(item({ kind: 'job', status: 'interview' }), true, now)).toMatchObject({ status: 'closed' })
    expect(donePatch(item({ kind: 'article', status: 'unread' }), true, now)).toMatchObject({ status: 'read' })
    expect(donePatch(item({ kind: 'note' }), true, now)).toMatchObject({ status: 'archived' })
  })

  it('reopens to the first status and clears done_at', () => {
    expect(donePatch(item({ kind: 'idea', status: 'done' }), false)).toEqual({ status: 'new', done_at: null })
  })

  it('keeps done_at in step with a chosen status', () => {
    const now = new Date('2026-12-09T12:00:00Z')
    expect(statusPatch(item(), 'dropped', now)).toEqual({ status: 'dropped', done_at: now.toISOString() })
    expect(statusPatch(item({ status: 'done', done_at: 'x' }), 'open', now)).toEqual({ status: 'open', done_at: null })
    expect(isDone(item({ kind: 'job', status: 'applied' }))).toBe(false)
  })
})

describe('changing kind', () => {
  it('moves the status onto one the new kind has', () => {
    expect(kindPatch(item({ status: 'open' }), 'idea')).toEqual({ kind: 'idea', status: 'new', done_at: null })
    expect(kindPatch(item({ status: 'open' }), 'note')).toEqual({ kind: 'note', status: 'open', done_at: null })
    const done = item({ status: 'done', done_at: '2026-12-01T00:00:00.000Z' })
    expect(kindPatch(done, 'job')).toEqual({ kind: 'job', status: 'closed', done_at: done.done_at })
  })
})

describe('corrections for the sorter', () => {
  it('logs category and kind changes with readable values', () => {
    const work = category({ name: 'Work' })
    const errands = category({ name: 'Personal errands' })
    const it1 = item({ title: 'Call the bank', category_id: work.id })
    const events = correctionEvents(it1, { category_id: errands.id, kind: 'note' }, [work, errands])
    expect(events).toEqual([
      {
        item_id: it1.id,
        item_title: 'Call the bank',
        field: 'category_id',
        old_value: { id: work.id, name: 'Work' },
        new_value: { id: errands.id, name: 'Personal errands' },
      },
      { item_id: it1.id, item_title: 'Call the bank', field: 'kind', old_value: 'task', new_value: 'note' },
    ])
  })

  it('logs nothing for other edits or unchanged values', () => {
    const it1 = item({ category_id: 'a' })
    expect(correctionEvents(it1, { title: 'New', category_id: 'a', kind: 'task' }, [])).toEqual([])
  })
})

describe('grouping', () => {
  it('groups by kind in registry order', () => {
    const groups = groupByKind([item({ kind: 'idea' }), item({ kind: 'task' }), item({ kind: 'mystery' })])
    expect(groups.map((g) => g.label)).toEqual(['Tasks', 'Ideas', 'mystery'])
  })

  it('files items outside active categories under Unfiled', () => {
    const active = new Set(['a'])
    expect(categoryKey({ category_id: 'a' }, active)).toBe('a')
    expect(categoryKey({ category_id: 'suggested' }, active)).toBe(UNFILED)
    expect(categoryKey({ category_id: null }, active)).toBe(UNFILED)
  })

  it('lists active life categories before reading ones', () => {
    const cats = activeCategories([
      category({ name: 'Essays', scope: 'reading', sort: 0 }),
      category({ name: 'Work', sort: 1 }),
      category({ name: 'Hidden', status: 'archived' }),
      category({ name: 'Academia', sort: 0 }),
    ])
    expect(cats.map((c) => c.name)).toEqual(['Academia', 'Work', 'Essays'])
  })
})

describe('dump status', () => {
  const capture = (status: CaptureRow['status'], updated_at = '2026-12-09T12:00:00.000Z'): CaptureRow => ({
    id: 'c',
    user_id: 'u',
    client_id: null,
    source: 'text',
    raw_text: 'x',
    url: null,
    audio_path: null,
    transcript: null,
    summary: null,
    status,
    error: null,
    created_at: '',
    updated_at,
    processed_at: null,
  })
  const now = new Date('2026-12-09T12:01:00.000Z')

  it('shows waiting with a retry when the sorter could not be reached', () => {
    expect(captureState(capture('queued'), false, 0, now)).toEqual({
      label: 'Waiting to be sorted',
      tone: 'waiting',
      canRetry: true,
    })
    expect(captureState(capture('done'), false, 3, now).label).toBe('Sorted · 3 items')
    expect(captureState(capture('failed'), false, 0, now).canRetry).toBe(true)
  })

  it('shows Sorting… for the whole call, even over an earlier failure', () => {
    expect(captureState(capture('queued'), true, 0, now)).toMatchObject({ label: 'Sorting…', canRetry: false })
    expect(captureState(capture('failed'), true, 0, now)).toMatchObject({ label: 'Sorting…', canRetry: false })
    expect(captureState(capture('sorting'), false, 0, now)).toMatchObject({ label: 'Sorting…', canRetry: false })
  })

  it('says why a dump is waiting, but only while it waits', () => {
    const note = "You've reached today's limit of 20 sorts."
    expect(waitingNote({ ...capture('queued'), error: note })).toBe(note)
    expect(captureState({ ...capture('queued'), error: note }, false, 0, now)).toMatchObject({ canRetry: true })
    expect(waitingNote({ ...capture('failed'), error: 'boom' })).toBeNull()
    expect(waitingNote(capture('queued'))).toBeNull()
  })

  it('offers a retry when a sort has been stuck for over ten minutes', () => {
    const stuck = capture('sorting', '2026-12-09T11:45:00.000Z')
    expect(captureState(stuck, false, 0, now)).toMatchObject({ tone: 'waiting', canRetry: true })
  })

  const recording = (status: CaptureRow['status'], transcript: string | null = null): CaptureRow => ({
    ...capture(status),
    source: 'voice',
    raw_text: null,
    audio_path: 'user/clip.webm',
    transcript,
    error: status === 'failed' ? "Voice dumps can't be sorted yet." : null,
  })

  it('keeps a recording without words as audio only', () => {
    expect(isAudioOnly(recording('queued'))).toBe(true)
    expect(isAudioOnly(recording('failed', '   '))).toBe(true)
    expect(isAudioOnly(recording('queued', 'call mum'))).toBe(false)
    expect(isAudioOnly(recording('done'))).toBe(false)
    expect(isAudioOnly(capture('queued'))).toBe(false)
    // The server writes a recording without words out, so it can be tried again.
    expect(captureState(recording('failed'), false, 0, now)).toMatchObject({ label: "Couldn't write this out", canRetry: true })
    expect(captureState(recording('queued'), false, 0, now)).toMatchObject({ label: 'Saved as audio only', canRetry: true })
    expect(captureState(recording('queued'), true, 0, now)).toMatchObject({ label: 'Writing out…', tone: 'busy' })
    expect(retryLabel(recording('queued'))).toBe('Write it out')
    expect(retryLabel(recording('failed'))).toBe('Try again')
  })

  it('turns typed words into a transcript that is sorted again', () => {
    expect(transcriptPatch(recording('failed'), '  call mum tonight \n')).toEqual({
      transcript: 'call mum tonight',
      status: 'queued',
      error: null,
    })
    const typed = { ...recording('failed'), ...transcriptPatch(recording('failed'), 'call mum')! }
    expect(isAudioOnly(typed)).toBe(false)
    expect(captureState(typed, false, 0, now)).toMatchObject({ label: 'Waiting to be sorted', canRetry: true })
  })

  it('saves no words when there are none, or the dump has some already', () => {
    expect(transcriptPatch(recording('queued'), '   ')).toBeNull()
    expect(transcriptPatch(recording('queued', 'already said'), 'more')).toBeNull()
    expect(transcriptPatch(recording('done'), 'late')).toBeNull()
    expect(transcriptPatch(capture('queued'), 'typed dump')).toBeNull()
  })
})

describe('link dumps', () => {
  it('recognises a bare link, with or without whitespace', () => {
    expect(dumpLink('https://example.substack.com/p/good-post')).toBe('https://example.substack.com/p/good-post')
    expect(dumpLink('  http://example.com/jobs/42?ref=home \n')).toBe('http://example.com/jobs/42?ref=home')
  })

  it('recognises a link with a short note and strips trailing punctuation', () => {
    expect(dumpLink('Worth reading for the paper: https://example.com/essay.')).toBe('https://example.com/essay')
    expect(dumpLink('See (https://en.wikipedia.org/wiki/Rust_(programming_language)).')).toBe(
      'https://en.wikipedia.org/wiki/Rust_(programming_language)',
    )
    expect(dumpLink('Check [https://jobs.example.com/123]! Apply by Friday')).toBe('https://jobs.example.com/123')
  })

  it('leaves plain dumps, multi-link dumps and long brain dumps as text', () => {
    expect(dumpLink('call mum tonight, buy milk')).toBeNull()
    expect(dumpLink('https://a.example/1 and https://b.example/2')).toBeNull()
    expect(dumpLink(`${'a'.repeat(281)} https://example.com/post`)).toBeNull()
  })

  it('ignores non-web links and bare hostnames', () => {
    expect(dumpLink('ftp://files.example.com/doc.pdf')).toBeNull()
    expect(dumpLink('javascript:alert(1)')).toBeNull()
    expect(dumpLink('http://localhost:3000/test')).toBeNull()
  })

  it('extracts a clean host label', () => {
    expect(linkHost('https://www.instagram.com/p/abc/')).toBe('instagram.com')
    expect(linkHost('https://example.substack.com/p/post')).toBe('example.substack.com')
    expect(linkHost('not a url')).toBe('not a url')
  })
})

describe('reading view', () => {
  const reading = category({ name: 'Essays', scope: 'reading' })
  const work = category({ name: 'Work' })
  const suggested = category({ name: 'New theme', scope: 'reading', status: 'suggested' })
  const article = (over: Partial<ItemRow>) => item({ kind: 'article', status: 'unread', ...over })

  it('groups articles with reading categories first and unfiled ones last', () => {
    const groups = readingGroups(
      [
        article({ title: 'loose' }),
        article({ title: 'not approved yet', category_id: suggested.id }),
        article({ title: 'at work', category_id: work.id }),
        article({ title: 'essay', category_id: reading.id }),
        article({ title: 'finished essay', category_id: reading.id, status: 'read' }),
        item({ title: 'a task', category_id: reading.id }),
      ],
      [work, reading, suggested],
      'unread',
    )
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ['Essays', 1],
      ['Work', 1],
      ['Unfiled', 2],
    ])
  })

  it('shows read and archived articles on their own', () => {
    const list = [article({}), article({ status: 'read' }), article({ status: 'archived' })]
    expect(readingGroups(list, [], 'read').flatMap((g) => g.items)).toEqual([list[1]])
    expect(readingGroups(list, [], 'archived').flatMap((g) => g.items)).toEqual([list[2]])
  })

  it('keeps an article with an unknown status visible', () => {
    expect(readingStatus({ status: 'open' })).toBe('unread')
  })

  it('opens web links only', () => {
    expect(itemUrl({ data: { url: 'https://example.com/a' } })).toBe('https://example.com/a')
    expect(itemUrl({ data: { url: 'javascript:alert(1)' } })).toBeNull()
    expect(itemUrl({ data: {} })).toBeNull()
  })
})

describe('jobs board', () => {
  const job = (over: Partial<ItemRow>) => item({ kind: 'job', status: 'saved', ...over })

  it('puts jobs in a column per stage, offers above closed ones', () => {
    const columns = jobColumns([
      job({ title: 'closed', status: 'closed' }),
      job({ title: 'offer', status: 'offer' }),
      job({ title: 'applied', status: 'applied' }),
      job({ title: 'later', due_on: '2026-12-20' }),
      job({ title: 'sooner', due_on: '2026-12-12' }),
      item({ title: 'a task' }),
    ])
    expect(columns.map((c) => [c.label, c.items.map((i) => i.title)])).toEqual([
      ['Saved', ['sooner', 'later']],
      ['Applying', []],
      ['Applied', ['applied']],
      ['Interview', []],
      ['Offer / closed', ['offer', 'closed']],
    ])
  })

  it('has a column for every stage a job can be in', () => {
    for (const status of getKind('job')!.statuses) {
      expect(jobStage({ status })).toBe(status)
      expect(jobColumns([job({ status })]).flatMap((c) => c.items)).toHaveLength(1)
    }
  })

  it('moves one stage at a time until closed, and keeps unknown stages visible', () => {
    expect(nextJobStage('saved')).toBe('applying')
    expect(nextJobStage('offer')).toBe('closed')
    expect(nextJobStage('closed')).toBeNull()
    expect(jobStage({ status: 'open' })).toBe('saved')
  })
})

describe('paging back through dumps', () => {
  const at = (id: string, created_at: string) => ({ id, created_at })

  it('orders by time, then by id when two share a time', () => {
    expect(isOlderCapture(at('b', '2026-12-08T10:00:00+00:00'), at('a', '2026-12-09T10:00:00+00:00'))).toBe(true)
    expect(isOlderCapture(at('a', '2026-12-09T10:00:00+00:00'), at('b', '2026-12-09T10:00:00+00:00'))).toBe(true)
    expect(isOlderCapture(at('b', '2026-12-09T10:00:00+00:00'), at('a', '2026-12-09T10:00:00+00:00'))).toBe(false)
    expect(isOlderCapture(at('a', '2026-12-09T10:00:00+00:00'), at('a', '2026-12-09T10:00:00+00:00'))).toBe(false)
  })

  it('keeps the microseconds Postgres stores, whatever the format', () => {
    const coarse = at('z', '2026-12-09T10:00:00.123+00:00')
    const fine = at('a', '2026-12-09T10:00:00.123456+00:00')
    expect(isOlderCapture(coarse, fine)).toBe(true)
    expect(isOlderCapture(at('a', '2026-12-09T10:00:00.5Z'), at('b', '2026-12-09T10:00:00.500000+00:00'))).toBe(true)
    expect(isOlderCapture(at('a', '2026-12-09T09:59:59.999999+00:00'), at('b', '2026-12-09T10:00:00+00:00'))).toBe(true)
  })

  it('finds the oldest dump loaded', () => {
    const rows = [at('a', '2026-12-09T10:00:00Z'), at('c', '2026-12-07T10:00:00Z'), at('b', '2026-12-08T10:00:00Z')]
    expect(oldestCapture(rows)?.id).toBe('c')
    expect(oldestCapture([])).toBeNull()
  })

  it('asks the server for dumps past the cursor', () => {
    expect(olderThanFilter(at('id-1', '2026-12-09T10:00:00.123+00:00'))).toBe(
      'created_at.lt."2026-12-09T10:00:00.123+00:00",and(created_at.eq."2026-12-09T10:00:00.123+00:00",id.lt.id-1)',
    )
  })

  it('counts what is left on the server', () => {
    expect(olderLeft(450, 200, 200)).toBe(250)
    expect(olderLeft(200, 200, 200)).toBe(0)
    expect(olderLeft(500, 120, 120)).toBe(0)
    // A page cut short at the cursor: the trimmed rows are still to come.
    expect(olderLeft(300, 200, 50)).toBe(250)
    expect(olderLeft(null, 200, 200)).toBe(1)
  })

  it('never folds the list back on a refresh', () => {
    const fresh = [at('n2', '2026-12-09T10:00:00Z'), at('n1', '2026-12-08T10:00:00Z')]
    const loaded = [at('n1', '2026-12-08T10:00:00Z'), at('o1', '2026-12-01T10:00:00Z'), at('o2', '2026-11-30T10:00:00Z')]
    expect(keepOlderPages(fresh, 10, loaded)).toEqual({ captures: [...fresh, loaded[1], loaded[2]], older: 8 })
    // Nothing older on the server: anything else in memory was deleted.
    expect(keepOlderPages(fresh, 0, loaded)).toEqual({ captures: fresh, older: 0 })
    // A dump inside the refreshed range that is gone stays gone.
    const deleted = [at('gone', '2026-12-08T12:00:00Z'), ...loaded]
    expect(keepOlderPages(fresh, 10, deleted).captures.map((c) => c.id)).toEqual(['n2', 'n1', 'o1', 'o2'])
  })

  it('counts every dump, loaded or not', () => {
    expect(dumpCount(200, 57)).toBe('257 so far')
    expect(dumpCount(3, 0)).toBe('3 so far')
    expect(dumpCount(0, 0)).toBe('')
  })
})

describe('To do page', () => {
  it('counts pinned, high-priority, overdue and due-within-two-days items as urgent', () => {
    expect(isUrgent(item({ pinned: true }), TODAY)).toBe(true)
    expect(isUrgent(item({ priority: 'high' }), TODAY)).toBe(true)
    expect(isUrgent(item({ due_on: '2026-11-01' }), TODAY)).toBe(true)
    expect(isUrgent(item({ due_on: '2026-12-11' }), TODAY)).toBe(true)
    expect(isUrgent(item({ due_on: '2026-12-12' }), TODAY)).toBe(false)
    expect(isUrgent(item(), TODAY)).toBe(false)
    expect(isUrgent(item({ priority: 'high', status: 'done' }), TODAY)).toBe(false)
    expect(isUrgent(item({ kind: 'idea', status: 'new', priority: 'high', reviewed: false }), TODAY)).toBe(false)
  })

  it('counts new tasks before they are kept, but not other new items', () => {
    expect(isUrgent(item({ priority: 'high', reviewed: false }), TODAY)).toBe(true)
    expect(isUrgent(item({ due_on: '2026-11-01', reviewed: false }), TODAY)).toBe(true)
    expect(inTaskLists(item({ reviewed: false }))).toBe(true)
    expect(inTaskLists(item({ kind: 'note', status: 'open', reviewed: false }))).toBe(false)
    expect(inTaskLists(item({ kind: 'note', status: 'open' }))).toBe(true)

    const work = category({ name: 'Work', sort: 1 })
    const newTask = item({ category_id: work.id, reviewed: false })
    const newOverdue = item({ due_on: '2026-12-01', reviewed: false })
    const newIdea = item({ kind: 'idea', status: 'new', category_id: work.id, reviewed: false })
    const kept = item({ category_id: work.id })
    const { urgent, groups } = todoSections([newTask, newOverdue, newIdea, kept], [work], TODAY)
    expect(urgent.map((i) => i.id)).toEqual([newOverdue.id])
    expect(groups.map((g) => g.key)).toEqual([work.id])
    expect(groups[0].items.map((i) => i.id).sort()).toEqual([newTask.id, kept.id].sort())

    const now = nowItems([item({ due_on: TODAY, reviewed: false })], TODAY).items
    expect(now).toHaveLength(1)
    const newPlain = item({ reviewed: false })
    expect(nextUpItems([newPlain], []).map((i) => i.id)).toEqual([newPlain.id])
  })

  it('keeps a new item when it is changed from a list', () => {
    const fresh = item({ reviewed: false })
    expect(keepPatch(fresh, { due_on: TODAY })).toEqual({ due_on: TODAY, reviewed: true })
    expect(keepPatch(fresh, { reviewed: false })).toEqual({ reviewed: false })
    const kept = item()
    expect(keepPatch(kept, { title: 'Renamed' })).toEqual({ title: 'Renamed' })
  })

  it('puts overdue first, then by due date, then pinned and high priority', () => {
    const high = item({ priority: 'high' })
    const pinned = item({ pinned: true })
    const tomorrow = item({ due_on: '2026-12-10' })
    const overdueOld = item({ due_on: '2026-11-01' })
    const overdueNew = item({ due_on: '2026-12-08' })
    const today = item({ due_on: TODAY })
    const { urgent } = todoSections([high, pinned, tomorrow, overdueNew, today, overdueOld], [], TODAY)
    expect(urgent.map((i) => i.id)).toEqual([overdueOld.id, overdueNew.id, today.id, tomorrow.id, pinned.id, high.id])
  })

  it('groups the other open tasks under their categories in category order, Unfiled last', () => {
    const work = category({ name: 'Work', sort: 2 })
    const home = category({ name: 'Home', sort: 1 })
    const empty = category({ name: 'Empty', sort: 3 })
    const reading = category({ name: 'Papers', scope: 'reading' })
    const dismissed = category({ name: 'Old', status: 'archived' })
    const w1 = item({ category_id: work.id, created_at: '2026-12-02T10:00:00.000Z' })
    const w2 = item({ category_id: work.id, due_on: '2026-12-20' })
    const h1 = item({ category_id: home.id })
    const loose = item()
    const inDismissed = item({ category_id: dismissed.id })
    const urgentWork = item({ category_id: work.id, priority: 'high' })
    const idea = item({ kind: 'idea', status: 'new', category_id: work.id })
    const article = item({ kind: 'article', status: 'unread', category_id: reading.id, priority: 'high' })
    const done = item({ category_id: home.id, status: 'done' })
    const { urgent, groups } = todoSections(
      [w1, w2, h1, loose, inDismissed, urgentWork, idea, article, done],
      [work, home, empty, reading, dismissed],
      TODAY,
    )
    expect(urgent.map((i) => i.id)).toEqual([urgentWork.id])
    expect(groups.map((g) => g.key)).toEqual([home.id, work.id, UNFILED])
    expect(groups[1].items.map((i) => i.id)).toEqual([w2.id, w1.id])
    expect(groups[2].items.map((i) => i.id).sort()).toEqual([loose.id, inDismissed.id].sort())
    expect(groups[2].category).toBeNull()
  })
})
