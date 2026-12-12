import { describe, expect, it } from 'vitest'
import {
  isNativeApp,
  keepForDumpBox,
  nativeSharesText,
  saveNativeShares,
  savedNotice,
  watchNativeShares,
} from '../src/lib/native.ts'
import { SHARE_KEY } from '../src/lib/share.ts'

function fake(initial?: string) {
  const m = new Map<string, string>(initial ? [[SHARE_KEY, initial]] : [])
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

describe('shares from the iPhone app', () => {
  it('is not the iPhone app in a browser or a test, and watches nothing there', () => {
    expect(isNativeApp).toBe(false)
    const stop = watchNativeShares({ save: () => Promise.reject(new Error('no')), keep: () => {} }, () => {})
    expect(stop).toBeTypeOf('function')
  })

  it('turns a share into dump text, as a share link would', () => {
    expect(nativeSharesText([{ title: 'A good read', url: 'https://example.com/a' }])).toBe(
      'A good read\nhttps://example.com/a',
    )
    // Safari and Instagram may send only text, with the link inside it.
    expect(nativeSharesText([{ text: 'https://www.nytimes.com/2026/12/09/well/spa.html?smid=nytcore-ios-share' }])).toBe(
      'https://www.nytimes.com/2026/12/09/well/spa.html?smid=nytcore-ios-share',
    )
    expect(nativeSharesText([{ text: 'Look at this https://instagram.com/p/x/' }])).toBe(
      'Look at this\nhttps://instagram.com/p/x/',
    )
  })

  it('ignores empty or odd shares', () => {
    expect(nativeSharesText([])).toBeNull()
    expect(nativeSharesText([{ title: '', text: ' ', url: '' }])).toBeNull()
    expect(nativeSharesText([{ text: 42 } as unknown as { text: string }])).toBeNull()
  })

  it('saves each share as its own dump, oldest first', async () => {
    const saved: string[] = []
    const kept: string[] = []
    const result = await saveNativeShares(
      [{ url: 'https://example.com/a' }, { text: '' }, { text: 'Call the bank' }],
      { save: async (t) => void saved.push(t), keep: (t) => void kept.push(t) },
    )
    expect(saved).toEqual(['https://example.com/a', 'Call the bank'])
    expect(kept).toEqual([])
    expect(result).toEqual({ saved: 2, kept: 0 })
  })

  it('puts a share it could not save into the dump box instead', async () => {
    const kept: string[] = []
    const result = await saveNativeShares([{ url: 'https://example.com/a' }, { url: 'https://example.com/b' }], {
      save: async (t) => {
        if (t.endsWith('/b')) throw new Error('No room on this device')
      },
      keep: (t) => void kept.push(t),
    })
    expect(kept).toEqual(['https://example.com/b'])
    expect(result).toEqual({ saved: 1, kept: 1 })
  })

  it('says what happened in a few words', () => {
    expect(savedNotice({ saved: 0, kept: 0 })).toBeNull()
    expect(savedNotice({ saved: 1, kept: 0 })).toBe('Saved what you shared. Kuteos is filing it in Read.')
    expect(savedNotice({ saved: 3, kept: 0 })).toBe('Saved 3 shares. Kuteos is filing them in Read.')
    expect(savedNotice({ saved: 0, kept: 1 })).toBe('What you shared is in the dump box to send.')
    expect(savedNotice({ saved: 2, kept: 1 })).toBe('Some shares are saved; the rest are in the dump box to send.')
  })

  it('adds a kept share after what was already kept, on a new line', () => {
    const store = fake('Earlier share')
    keepForDumpBox('https://example.com/b', store)
    expect(store.m.get(SHARE_KEY)).toBe('Earlier share\nhttps://example.com/b')
  })
})
