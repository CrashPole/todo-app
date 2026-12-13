import type { ItemRow } from '@kuteos/core'
import { KINDS } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { itemUrl, KIND_PLACES, newElsewhere } from '../src/lib/logic.ts'

const item = (id: string, kind: string, reviewed = false, data: Record<string, unknown> = {}): ItemRow =>
  ({ id, kind, reviewed, title: id, data }) as unknown as ItemRow

describe('where each kind of item lives', () => {
  it('has a page for every kind', () => {
    for (const k of KINDS) expect(KIND_PLACES[k.id], k.id).toBeDefined()
  })

  it('tells To do where the rest of the new items went, not counting its own or kept ones', () => {
    const items = [
      item('t1', 'task'),
      item('q1', 'quote'),
      item('a1', 'article'),
      item('a2', 'article'),
      item('a3', 'article', true),
      item('b1', 'book'),
    ]
    expect(newElsewhere(items, ['task'])).toEqual([
      { kind: 'article', count: 2, what: '2 articles', label: 'Read', href: '#reading' },
      { kind: 'quote', count: 1, what: '1 quote', label: 'Quotes', href: '#quotes' },
      { kind: 'book', count: 1, what: '1 book', label: 'Shelf', href: '#shelf' },
    ])
    expect(newElsewhere([item('t1', 'task')], ['task'])).toEqual([])
  })

  it('lets a to-do saved from a link open it', () => {
    expect(itemUrl(item('t', 'task', true, { url: 'https://shop.example/serum' }))).toBe('https://shop.example/serum')
    expect(itemUrl(item('t', 'task', true, { url: 'javascript:alert(1)' }))).toBeNull()
  })
})
