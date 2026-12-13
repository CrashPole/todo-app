import { describe, expect, it } from 'vitest'
import {
  freshMiss,
  MISS_WAIT_MS,
  articleFromPick,
  authorsText,
  hasInterests,
  paperMeta,
  type PaperPick,
  readAnswer,
  safeLink,
  snippet,
} from '../src/lib/papers.ts'

const pick = (extra: Record<string, unknown> = {}) => ({
  id: 'p1',
  local_date: '2026-12-12',
  source: 'arxiv',
  source_id: 'arxiv:2612.01234',
  title: 'Deep learning for soil carbon',
  authors: ['Grace Hopper', 'Katherine Johnson'],
  venue: 'arXiv (cs.LG)',
  abstract: 'We study soil carbon.',
  url: 'https://arxiv.org/abs/2612.01234',
  published_on: '2026-12-10',
  open_access: true,
  feedback: null,
  item_id: null,
  ...extra,
})

describe('papers', () => {
  it('reads the function answer and keeps only what it understands', () => {
    expect(readAnswer({ status: 'no-interests' })).toEqual({ status: 'no-interests' })
    expect(readAnswer({ status: 'none-found' })).toEqual({ status: 'none-found' })
    expect(readAnswer({ status: 'unreachable' })).toEqual({ status: 'unreachable' })
    expect(readAnswer({ status: 'sideways' })).toBeNull()
    const answer = readAnswer({ status: 'ok', pick: pick({ authors: ['A', 7, ' '], feedback: 'love', extra: 'x' }) })
    expect(answer?.status).toBe('ok')
    if (answer?.status !== 'ok') return
    expect(answer.pick.authors).toEqual(['A'])
    expect(answer.pick.feedback).toBeNull()
    expect(answer.pick).not.toHaveProperty('extra')
    expect(readAnswer({ status: 'ok', pick: pick({ feedback: 'more' }) })).toMatchObject({ pick: { feedback: 'more' } })
  })

  it('refuses a pick without a title or with a link a browser should not open', () => {
    expect(readAnswer({ status: 'ok', pick: pick({ url: 'javascript:alert(1)' }) })).toBeNull()
    expect(readAnswer({ status: 'ok', pick: pick({ url: 'data:text/html,hi' }) })).toBeNull()
    expect(readAnswer({ status: 'ok', pick: pick({ title: '  ' }) })).toBeNull()
    expect(readAnswer({ status: 'ok' })).toBeNull()
    expect(readAnswer(null)).toBeNull()
    expect(readAnswer({ error: 'x' })).toBeNull()
  })

  it('only opens http and https links', () => {
    expect(safeLink('https://doi.org/10.1/x')).toBe('https://doi.org/10.1/x')
    expect(safeLink('http://arxiv.org/abs/1')).toBe('http://arxiv.org/abs/1')
    for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'vbscript:x', 'file:///etc', '/x', '', null, 3]) {
      expect(safeLink(bad), String(bad)).toBeNull()
    }
  })

  it('lists a few authors, then et al.', () => {
    expect(authorsText([])).toBe('')
    expect(authorsText(['Ada'])).toBe('Ada')
    expect(authorsText(['Ada', 'Alan'])).toBe('Ada and Alan')
    expect(authorsText(['Ada', 'Alan', 'Grace'])).toBe('Ada, Alan and Grace')
    expect(authorsText(['Ada', 'Alan', 'Grace', 'Kate'])).toBe('Ada, Alan, Grace et al.')
  })

  it('cuts the abstract at a word', () => {
    expect(snippet(null)).toEqual({ text: '', more: false })
    expect(snippet(' Short  one. ')).toEqual({ text: 'Short one.', more: false })
    const long = snippet('word '.repeat(100), 50)
    expect(long.more).toBe(true)
    expect(long.text.endsWith('word…')).toBe(true)
    expect(long.text.length).toBeLessThanOrEqual(51)
  })

  it('shows the venue, the date and open access in one line', () => {
    expect(paperMeta({ venue: 'Nature', published_on: '2026-12-03', open_access: true })).toBe('Nature · 3 Dec 2026 · Open access')
    expect(paperMeta({ venue: null, published_on: 'soon', open_access: false })).toBe('')
  })

  it('knows when there is nothing to search for', () => {
    expect(hasInterests('')).toBe(false)
    expect(hasInterests('  \n ,; ')).toBe(false)
    expect(hasInterests(null)).toBe(false)
    expect(hasInterests('soil carbon')).toBe(true)
  })

  it('turns a saved paper into a reading-list article', () => {
    const p = readAnswer({ status: 'ok', pick: pick() })
    if (p?.status !== 'ok') throw new Error('no pick')
    expect(articleFromPick(p.pick)).toEqual({
      title: 'Deep learning for soil carbon',
      body: 'We study soil carbon.',
      url: 'https://arxiv.org/abs/2612.01234',
      site: 'arXiv (cs.LG)',
      author: 'Grace Hopper and Katherine Johnson',
    })
    const bare: PaperPick = { ...p.pick, venue: null, abstract: null, authors: [], source: 'openalex' }
    expect(articleFromPick(bare)).toMatchObject({ site: 'OpenAlex', body: null, author: null })
  })
})

describe('remembering a day with no paper', () => {
  const miss = { date: '2026-12-13', interests: 'ai safety', at: 1_000_000, kind: 'none-found' }
  it('holds for half an hour, for the same day and interests', () => {
    expect(freshMiss(miss, '2026-12-13', 'ai safety', 1_000_000 + 60_000)).toEqual(miss)
    expect(freshMiss({ ...miss, kind: 'unreachable' }, '2026-12-13', 'ai safety', 1_000_000)?.kind).toBe('unreachable')
  })
  it('lapses after the wait, on a new day, or when the interests change', () => {
    expect(freshMiss(miss, '2026-12-13', 'ai safety', 1_000_000 + MISS_WAIT_MS)).toBeNull()
    expect(freshMiss(miss, '2026-12-14', 'ai safety', 1_000_000)).toBeNull()
    expect(freshMiss(miss, '2026-12-13', 'oceans', 1_000_000)).toBeNull()
  })
  it('ignores anything else stored there', () => {
    expect(freshMiss(null, '2026-12-13', 'ai safety', 1_000_000)).toBeNull()
    expect(freshMiss({ ...miss, kind: 'ok' }, '2026-12-13', 'ai safety', 1_000_000)).toBeNull()
    expect(freshMiss({ ...miss, at: 'soon' }, '2026-12-13', 'ai safety', 1_000_000)).toBeNull()
    expect(freshMiss({ ...miss, at: 2_000_000 }, '2026-12-13', 'ai safety', 1_000_000)).toBeNull()
  })
})
