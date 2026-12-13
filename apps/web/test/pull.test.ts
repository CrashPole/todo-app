import { describe, expect, it } from 'vitest'
import { PULL_MAX, PULL_START, PULL_TRIGGER, pullAllowed, pullReady, pullShown } from '../src/lib/pull.ts'

/** A stand-in for a DOM element: `fields` are the selectors it matches. */
function el(opts: { field?: boolean; noPull?: boolean; scrollTop?: number; parent?: Element | null } = {}): Element {
  return {
    scrollTop: opts.scrollTop ?? 0,
    parentElement: opts.parent ?? null,
    matches: (selector: string) =>
      (opts.field === true && selector.includes('textarea')) || (opts.noPull === true && selector.includes('data-no-pull')),
  } as unknown as Element
}

describe('pull to refresh', () => {
  it('ignores a small wobble, then follows the finger at half speed up to a stop', () => {
    expect(pullShown(0)).toBe(0)
    expect(pullShown(PULL_START)).toBe(0)
    expect(pullShown(PULL_START + 40)).toBe(20)
    expect(pullShown(5000)).toBe(PULL_MAX)
  })

  it('refreshes only when let go far enough down', () => {
    expect(pullReady(PULL_TRIGGER - 1)).toBe(false)
    expect(pullReady(PULL_TRIGGER)).toBe(true)
    expect(pullReady(pullShown(PULL_START + PULL_TRIGGER * 2))).toBe(true)
  })

  it('starts only at the top of the page, with no window open', () => {
    const page = el()
    expect(pullAllowed({ scrollY: 0, windowOpen: false, target: page })).toBe(true)
    expect(pullAllowed({ scrollY: 30, windowOpen: false, target: page })).toBe(false)
    expect(pullAllowed({ scrollY: 0, windowOpen: true, target: page })).toBe(false)
  })

  it("doesn't start in a field, a list scrolled down, or a place that asks not to", () => {
    expect(pullAllowed({ scrollY: 0, windowOpen: false, target: el({ field: true }) })).toBe(false)
    const scrolledList = el({ scrollTop: 120 })
    expect(pullAllowed({ scrollY: 0, windowOpen: false, target: el({ parent: scrolledList }) })).toBe(false)
    expect(pullAllowed({ scrollY: 0, windowOpen: false, target: el({ parent: el({ noPull: true }) }) })).toBe(false)
  })
})
