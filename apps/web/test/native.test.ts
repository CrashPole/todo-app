import { describe, expect, it } from 'vitest'
import { isNativeApp, keepNativeShares, nativeSharesText } from '../src/lib/native.ts'
import { SHARE_KEY } from '../src/lib/share.ts'

function fake(initial?: string) {
  const m = new Map<string, string>(initial ? [[SHARE_KEY, initial]] : [])
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

describe('shares from the iPhone app', () => {
  it('is not the iPhone app in a browser or a test', () => {
    expect(isNativeApp).toBe(false)
  })

  it('turns each share into dump text, as a share link would', () => {
    expect(nativeSharesText([{ title: 'A good read', url: 'https://example.com/a' }])).toBe(
      'A good read\nhttps://example.com/a',
    )
    // Instagram and others send only text, with the link inside it.
    expect(nativeSharesText([{ text: 'Look at this https://instagram.com/p/x/' }])).toBe(
      'Look at this\nhttps://instagram.com/p/x/',
    )
  })

  it('keeps several shares in order, each once', () => {
    const one = { url: 'https://example.com/a' }
    const two = { text: 'Call the bank' }
    expect(nativeSharesText([one, two, one])).toBe('https://example.com/a\nCall the bank')
  })

  it('ignores empty or odd shares', () => {
    expect(nativeSharesText([])).toBeNull()
    expect(nativeSharesText([{ title: '', text: ' ', url: '' }])).toBeNull()
    expect(nativeSharesText([{ text: 42 } as unknown as { text: string }])).toBeNull()
  })

  it('adds to what was already kept, after it on a new line', () => {
    const store = fake('Earlier share')
    expect(keepNativeShares([{ url: 'https://example.com/b' }], store)).toBe(true)
    expect(store.m.get(SHARE_KEY)).toBe('Earlier share\nhttps://example.com/b')
    expect(keepNativeShares([], store)).toBe(false)
  })
})
