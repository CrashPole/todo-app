import { describe, expect, it } from 'vitest'
import { claimShare, mergeShare, parseShare, SHARE_KEY, takeShare, withoutShare } from '../src/lib/share.ts'

function fake() {
  const m = new Map<string, string>()
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  }
}

const q = (params: Record<string, string>) => '?' + new URLSearchParams(params).toString()

describe('parseShare', () => {
  it('ignores an ordinary start', () => {
    expect(parseShare('')).toBeNull()
    expect(parseShare('?foo=1')).toBeNull()
    expect(parseShare(q({ title: '', text: '  ', url: '' }))).toBeNull()
  })
  it('takes a plain url', () => {
    expect(parseShare(q({ url: ' https://example.com/a ' }))).toBe('https://example.com/a')
  })
  it('finds the url inside text, as Android sends it', () => {
    expect(parseShare(q({ title: 'Post', text: 'Look at this https://example.com/p/1' }))).toBe(
      'Look at this\nhttps://example.com/p/1',
    )
    expect(parseShare(q({ text: 'https://example.com/p/1' }))).toBe('https://example.com/p/1')
  })
  it('shows a url in both text and url once', () => {
    expect(parseShare(q({ text: 'Great read https://example.com/x', url: 'https://example.com/x' }))).toBe(
      'Great read\nhttps://example.com/x',
    )
  })
  it('uses the title as the note when there is no text', () => {
    expect(parseShare(q({ title: '  A good article ', url: 'https://example.com/x' }))).toBe(
      'A good article\nhttps://example.com/x',
    )
    expect(parseShare(q({ title: 'https://example.com/x', url: 'https://example.com/x' }))).toBe(
      'https://example.com/x',
    )
  })
  it('keeps shared text without a link', () => {
    expect(parseShare(q({ text: '  buy   milk  ' }))).toBe('buy milk')
  })
})

describe('withoutShare', () => {
  it('drops only the share params', () => {
    expect(withoutShare('https://kuteos.com/next/?title=a&text=b&url=c&x=1#h')).toBe('/next/?x=1#h')
    expect(withoutShare('https://kuteos.com/next/?text=b')).toBe('/next/')
    expect(withoutShare('https://kuteos.com/next/')).toBeNull()
  })
})

describe('mergeShare', () => {
  it('fills an empty box', () => {
    expect(mergeShare('', 'https://example.com')).toBe('https://example.com')
    expect(mergeShare('  \n', 'https://example.com')).toBe('https://example.com')
  })
  it('appends after a draft on a new line', () => {
    expect(mergeShare('half typed\n', 'https://example.com')).toBe('half typed\nhttps://example.com')
  })
  it('does not add the same share twice', () => {
    expect(mergeShare('note\nhttps://example.com', 'https://example.com')).toBe('note\nhttps://example.com')
  })
})

describe('takeShare and claimShare', () => {
  it('cleans the address bar and keeps the share until claimed', () => {
    const store = fake()
    const calls: string[] = []
    const history = { state: null, replaceState: (_s: unknown, _t: string, url?: string | URL | null) => void calls.push(String(url)) }
    const href = 'https://kuteos.com/next/' + q({ text: 'see https://example.com/a' })
    takeShare({ href, search: new URL(href).search }, history, store)
    expect(calls).toEqual(['/next/'])
    expect(store.m.get(SHARE_KEY)).toBe('see\nhttps://example.com/a')
    expect(claimShare(store)).toBe('see\nhttps://example.com/a')
    expect(claimShare(store)).toBeNull()
  })
  it('leaves an ordinary start alone', () => {
    const store = fake()
    let called = false
    takeShare({ href: 'https://kuteos.com/next/', search: '' }, { state: null, replaceState: () => void (called = true) }, store)
    expect(called).toBe(false)
    expect(store.m.size).toBe(0)
  })
})
