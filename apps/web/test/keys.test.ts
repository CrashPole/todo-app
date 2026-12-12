import { describe, expect, it } from 'vitest'
import { searchShortcut } from '../src/lib/keys.ts'

describe('shortcut labels', () => {
  it('writes the search shortcut the way the device does', () => {
    expect(searchShortcut(true)).toBe('⌘K')
    expect(searchShortcut(false)).toBe('Ctrl K')
  })
})
