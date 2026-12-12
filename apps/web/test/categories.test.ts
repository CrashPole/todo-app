import type { CategoryRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  archivedCategories,
  CATEGORY_COLOURS,
  categoryNameProblem,
  categoryPatch,
  cleanCategoryName,
  findCategoryByName,
  nextCategorySort,
  suggestCategoryColour,
} from '../src/lib/categories.ts'
import { activeCategories, categoryKey, readingGroups, UNFILED } from '../src/lib/logic.ts'

const cat = (over: Partial<CategoryRow>): CategoryRow => ({
  id: 'c1',
  user_id: 'u1',
  name: 'Work',
  colour: CATEGORY_COLOURS[0].value,
  icon: null,
  scope: 'life',
  status: 'active',
  sort: 0,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  ...over,
})

const list = [
  cat({ id: 'work', name: 'Work', sort: 0 }),
  cat({ id: 'garden', name: 'Garden', status: 'archived', sort: 3, colour: CATEGORY_COLOURS[1].value }),
  cat({ id: 'travel', name: 'Travel', status: 'suggested', sort: 4 }),
  cat({ id: 'long', name: 'Long reads', scope: 'reading', sort: 0 }),
]

describe('palette', () => {
  it('has the default colours, each named once', () => {
    expect(CATEGORY_COLOURS.length).toBe(6)
    expect(new Set(CATEGORY_COLOURS.map((c) => c.value)).size).toBe(6)
    expect(CATEGORY_COLOURS.every((c) => /^#[0-9A-F]{6}$/.test(c.value) && c.label)).toBe(true)
  })
})

describe('cleanCategoryName', () => {
  it('trims and collapses spaces', () => {
    expect(cleanCategoryName('  Side   projects ')).toBe('Side projects')
  })
})

describe('categoryNameProblem', () => {
  it('needs a name of at most 60 characters', () => {
    expect(categoryNameProblem(list, 'life', '   ')).toMatch(/name/)
    expect(categoryNameProblem(list, 'life', 'x'.repeat(61))).toMatch(/60/)
    expect(categoryNameProblem(list, 'life', 'x'.repeat(60))).toBeNull()
  })
  it('refuses a name already used in the same scope, whatever the case', () => {
    expect(categoryNameProblem(list, 'life', ' work ')).toMatch(/already a category/)
    expect(categoryNameProblem(list, 'life', 'GARDEN')).toMatch(/archived/)
    expect(categoryNameProblem(list, 'life', 'travel')).toMatch(/suggested/)
  })
  it('allows the same name in the other scope', () => {
    expect(categoryNameProblem(list, 'reading', 'Work')).toBeNull()
    expect(categoryNameProblem(list, 'life', 'Long reads')).toBeNull()
  })
  it('lets a category keep its own name or change its case', () => {
    expect(categoryNameProblem(list, 'life', 'WORK', 'work')).toBeNull()
    expect(categoryNameProblem(list, 'life', 'Garden', 'work')).toMatch(/archived/)
  })
})

describe('findCategoryByName', () => {
  it('finds across statuses, within a scope', () => {
    expect(findCategoryByName(list, 'life', 'garden')?.id).toBe('garden')
    expect(findCategoryByName(list, 'reading', 'garden')).toBeUndefined()
  })
})

describe('nextCategorySort', () => {
  it('goes after the others in its scope', () => {
    expect(nextCategorySort(list, 'life')).toBe(5)
    expect(nextCategorySort(list, 'reading')).toBe(1)
    expect(nextCategorySort([], 'reading')).toBe(0)
  })
})

describe('suggestCategoryColour', () => {
  it('picks the least used active colour in the scope', () => {
    expect(suggestCategoryColour([], 'reading')).toBe(CATEGORY_COLOURS[0].value)
    // Work uses the first colour; the archived Garden doesn't count.
    expect(suggestCategoryColour(list, 'life')).toBe(CATEGORY_COLOURS[1].value)
  })
  it('ignores case in stored colours', () => {
    const lower = [cat({ colour: CATEGORY_COLOURS[0].value.toLowerCase() })]
    expect(suggestCategoryColour(lower, 'life')).toBe(CATEGORY_COLOURS[1].value)
  })
})

describe('archivedCategories', () => {
  it('lists only archived ones, life first then by name', () => {
    const rows = [...list, cat({ id: 'old', name: 'Old reads', scope: 'reading', status: 'archived' }), cat({ id: 'art', name: 'Art', status: 'archived' })]
    expect(archivedCategories(rows).map((c) => c.id)).toEqual(['art', 'garden', 'old'])
  })
})

describe('categoryPatch', () => {
  const work = list[0]
  it('keeps only what changed', () => {
    expect(categoryPatch(work, { name: ' Work ' })).toBeNull()
    expect(categoryPatch(work, { name: 'Day  job' })).toEqual({ name: 'Day job' })
    expect(categoryPatch(work, { colour: CATEGORY_COLOURS[2].value })).toEqual({ colour: CATEGORY_COLOURS[2].value })
    expect(categoryPatch(work, { name: '   ' })).toBeNull()
  })
})

describe('archived categories in the views', () => {
  it('drop out of the tabs, and their items come back when the category does', () => {
    const item = { category_id: 'garden' }
    const ids = (rows: CategoryRow[]) => new Set(activeCategories(rows).map((c) => c.id))
    expect(activeCategories(list).map((c) => c.id)).not.toContain('garden')
    expect(categoryKey(item, ids(list))).toBe(UNFILED)
    const back = list.map((c) => (c.id === 'garden' ? { ...c, status: 'active' as const } : c))
    expect(categoryKey(item, ids(back))).toBe('garden')
  })
  it('a hand-made reading category groups articles before Unfiled', () => {
    const article = (id: string, category_id: string | null) =>
      ({ id, kind: 'article', status: 'unread', category_id, pinned: false, due_on: null, created_at: '2026-12-01T00:00:00Z' }) as never
    const groups = readingGroups([article('a', 'long'), article('b', null)], list, 'unread')
    expect(groups.map((g) => g.key)).toEqual(['long', UNFILED])
  })
})
