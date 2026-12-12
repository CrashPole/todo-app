import { describe, expect, it } from 'vitest'
import { detailsButtonLabel, hasDetails, personPatch, PRIORITIES } from '../src/lib/details.ts'

const plain = { due_on: null, person: null, priority: 'normal' as const }

describe('hasDetails', () => {
  it('is false for a plain item', () => {
    expect(hasDetails(plain)).toBe(false)
    expect(hasDetails({ ...plain, person: '   ' })).toBe(false)
  })
  it('is true when any detail is set', () => {
    expect(hasDetails({ ...plain, due_on: '2026-12-20' })).toBe(true)
    expect(hasDetails({ ...plain, person: 'Sam' })).toBe(true)
    expect(hasDetails({ ...plain, priority: 'high' })).toBe(true)
    expect(hasDetails({ ...plain, priority: 'low' })).toBe(true)
  })
})

describe('detailsButtonLabel', () => {
  it('invites adding details, or editing them once set', () => {
    expect(detailsButtonLabel(plain)).toBe('Add date, person…')
    expect(detailsButtonLabel({ ...plain, person: 'Sam' })).toBe('Edit details')
  })
})

describe('personPatch', () => {
  it('trims and saves a new name', () => {
    expect(personPatch({ person: null }, '  Sam ')).toEqual({ person: 'Sam' })
    expect(personPatch({ person: 'Sam' }, 'Alex')).toEqual({ person: 'Alex' })
  })
  it('clears the person when blank', () => {
    expect(personPatch({ person: 'Sam' }, '  ')).toEqual({ person: null })
  })
  it('skips saving when nothing changed', () => {
    expect(personPatch({ person: 'Sam' }, ' Sam ')).toBeNull()
    expect(personPatch({ person: null }, '')).toBeNull()
  })
})

describe('PRIORITIES', () => {
  it('lists low, normal and high in order', () => {
    expect(PRIORITIES.map((p) => p.id)).toEqual(['low', 'normal', 'high'])
  })
})
