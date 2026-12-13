import type { CategoryRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { dueFor, TASK_TITLE_MAX, taskCategories, taskFields, taskTitle } from '../src/lib/todo.ts'

let n = 0

function category(over: Partial<CategoryRow> = {}): CategoryRow {
  n++
  return {
    id: `c-${n}`,
    user_id: 'u',
    name: `Category ${n}`,
    colour: '#3a6653',
    icon: null,
    scope: 'life',
    status: 'active',
    sort: n,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...over,
  }
}

describe('a to-do typed by hand', () => {
  it('keeps one tidy line', () => {
    expect(taskTitle('  Call   the\nplumber  ')).toBe('Call the plumber')
    expect(taskTitle('   ')).toBeNull()
    expect(taskTitle('x'.repeat(400))).toHaveLength(TASK_TITLE_MAX)
  })

  it('is saved as a normal task unless flagged', () => {
    expect(taskFields({ title: 'Buy milk' })).toEqual({ title: 'Buy milk', category_id: null, due_on: null, priority: 'normal' })
    expect(taskFields({ title: 'Pay rent', categoryId: 'c-1', dueOn: '2026-12-20', urgent: true })).toEqual({
      title: 'Pay rent',
      category_id: 'c-1',
      due_on: '2026-12-20',
      priority: 'high',
    })
  })

  it('saves nothing without words, and drops a date it cannot read', () => {
    expect(taskFields({ title: ' ' })).toBeNull()
    expect(taskFields({ title: 'Book dentist', dueOn: 'soon' })?.due_on).toBeNull()
    expect(taskFields({ title: 'Book dentist', categoryId: '' })?.category_id).toBeNull()
  })

  it('keeps an optional note and safe web link, and drops unsafe links', () => {
    expect(
      taskFields({
        title: 'Klubnacht',
        dueOn: '2026-12-19',
        body: '  Berghain · 23:59  ',
        url: 'https://www.berghain.berlin/en/events/1',
      }),
    ).toEqual({
      title: 'Klubnacht',
      category_id: null,
      due_on: '2026-12-19',
      priority: 'normal',
      body: 'Berghain · 23:59',
      url: 'https://www.berghain.berlin/en/events/1',
    })
    expect(taskFields({ title: 'Event', url: 'javascript:alert(1)' })?.url).toBeUndefined()
    expect(taskFields({ title: 'Event', body: '   ' })?.body).toBeUndefined()
  })

  it('turns a quick due choice into a date', () => {
    expect(dueFor('none', '2026-12-13')).toBeNull()
    expect(dueFor('today', '2026-12-13')).toBe('2026-12-13')
    expect(dueFor('tomorrow', '2026-12-31')).toBe('2027-01-01')
    expect(dueFor('week', '2026-12-13')).toBe('2026-12-20')
    expect(dueFor('pick', '2026-12-13', '2027-02-01')).toBe('2027-02-01')
    expect(dueFor('pick', '2026-12-13')).toBeNull()
  })

  it('offers only the active life categories', () => {
    const home = category({ name: 'Home', sort: 2 })
    const work = category({ name: 'Work', sort: 1 })
    const papers = category({ name: 'Papers', scope: 'reading' })
    const old = category({ name: 'Old', status: 'archived' })
    const maybe = category({ name: 'Maybe', status: 'suggested' })
    expect(taskCategories([home, work, papers, old, maybe]).map((c) => c.name)).toEqual(['Work', 'Home'])
  })
})
