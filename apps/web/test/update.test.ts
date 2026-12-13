import { describe, expect, it, vi } from 'vitest'
import { BUILD, checkOnResume, RESUME_CHECK_MS } from '../src/lib/update.ts'

function fakePage() {
  const listeners = new Set<() => void>()
  const page = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }
  const set = (state: DocumentVisibilityState) => {
    page.visibilityState = state
    for (const fn of listeners) fn()
  }
  return { page: page as unknown as Document, set, listeners }
}

describe('looking for a new version on coming back', () => {
  it('looks when Kuteos comes back after a while away', () => {
    const { page, set } = fakePage()
    let t = 0
    const check = vi.fn()
    checkOnResume(check, page, () => t)
    set('hidden')
    t = RESUME_CHECK_MS + 1
    set('visible')
    expect(check).toHaveBeenCalledTimes(1)
  })

  it("doesn't look after a quick switch away and back", () => {
    const { page, set } = fakePage()
    let t = 0
    const check = vi.fn()
    checkOnResume(check, page, () => t)
    set('hidden')
    t = 5_000
    set('visible')
    expect(check).not.toHaveBeenCalled()
  })

  it('counts from the first time it went out of sight, and stops when asked', () => {
    const { page, set, listeners } = fakePage()
    let t = 0
    const check = vi.fn()
    const stop = checkOnResume(check, page, () => t)
    set('hidden')
    t = 40_000
    set('hidden')
    t = RESUME_CHECK_MS
    set('visible')
    expect(check).toHaveBeenCalledTimes(1)
    stop()
    expect(listeners.size).toBe(0)
  })

  it('says which version is running', () => {
    expect(BUILD).toBeTruthy()
  })
})
