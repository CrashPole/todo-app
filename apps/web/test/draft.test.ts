import { describe, expect, it } from 'vitest'
import { draftKey, loadDraft, OLD_DRAFT_KEY, saveDraft } from '../src/lib/draft.ts'

function fake() {
  const m = new Map<string, string>()
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  }
}

describe('draft per account', () => {
  it('keys by user', () => {
    expect(draftKey('a')).not.toBe(draftKey('b'))
  })
  it('moves an old draft to the first user once', () => {
    const s = fake()
    s.m.set(OLD_DRAFT_KEY, 'half typed')
    expect(loadDraft(s, 'a')).toBe('half typed')
    expect(s.m.has(OLD_DRAFT_KEY)).toBe(false)
    expect(s.m.get(draftKey('a'))).toBe('half typed')
    expect(loadDraft(s, 'b')).toBe('')
  })
  it('keeps users apart and prefers their own draft', () => {
    const s = fake()
    saveDraft(s, 'a', 'mine')
    s.m.set(OLD_DRAFT_KEY, 'old')
    expect(loadDraft(s, 'a')).toBe('mine')
    expect(loadDraft(s, 'b')).toBe('old')
  })
  it('clears on empty text', () => {
    const s = fake()
    saveDraft(s, 'a', 'x')
    saveDraft(s, 'a', '')
    expect(s.m.size).toBe(0)
  })
})
