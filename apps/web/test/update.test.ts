import { describe, expect, it, vi } from 'vitest'
import { BUILD, checkOnResume, RESUME_CHECK_MS, updateBeforeReload, whenActive } from '../src/lib/update.ts'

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

function fakeWorker(state: ServiceWorkerState = 'installing') {
  const listeners = new Set<() => void>()
  const worker = {
    state,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }
  const to = (next: ServiceWorkerState) => {
    worker.state = next
    for (const fn of [...listeners]) fn()
  }
  return { worker: worker as unknown as ServiceWorker, to, listeners }
}

describe('waiting for a new version before a pull reloads', () => {
  it('waits until a downloading version is in charge', async () => {
    const { worker, to, listeners } = fakeWorker()
    const reg = { update: () => Promise.resolve(), installing: worker, waiting: null }
    const found = vi.fn()
    const result = updateBeforeReload(found, reg, 5000)
    await new Promise((r) => setTimeout(r, 0))
    expect(found).toHaveBeenCalledTimes(1)
    to('installed')
    to('activating')
    to('activated')
    expect(await result).toBe(true)
    expect(listeners.size).toBe(0)
  })

  it("reloads at once when there's no new version, or no service worker", async () => {
    const found = vi.fn()
    expect(await updateBeforeReload(found, { update: () => Promise.resolve(), installing: null, waiting: null })).toBe(false)
    expect(await updateBeforeReload(found, null)).toBe(false)
    expect(found).not.toHaveBeenCalled()
  })

  it('gives up when the new version fails or takes too long', async () => {
    const failing = fakeWorker()
    const result = whenActive(failing.worker, 5000)
    failing.to('redundant')
    expect(await result).toBe(false)
    expect(await whenActive(fakeWorker().worker, 20)).toBe(false)
    expect(await whenActive(fakeWorker('activated').worker, 20)).toBe(true)
  })

  it("doesn't wait forever for the look itself", async () => {
    const { worker } = fakeWorker('activated')
    vi.useFakeTimers()
    try {
      const result = updateBeforeReload(() => {}, { update: () => new Promise(() => {}), installing: worker, waiting: null }, 10_000)
      await vi.advanceTimersByTimeAsync(4000)
      expect(await result).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
