import { describe, expect, it } from 'vitest'
import { classicShareRedirect } from '../src/lib/redirect.ts'

const at = (search: string, hash = '') => ({ pathname: '/', search, hash })

describe('old share links', () => {
  it('send grocery lists to the classic app', () => {
    expect(classicShareRedirect(at('?grocery=abc123'), '/')).toBe('/classic/?grocery=abc123')
  })

  it('send guest lists to the classic app', () => {
    expect(classicShareRedirect(at('?guests=xyz'), '/')).toBe('/classic/?guests=xyz')
  })

  it('keep the whole query and the hash', () => {
    expect(classicShareRedirect(at('?grocery=abc&x=1', '#top'), '/')).toBe('/classic/?grocery=abc&x=1#top')
  })

  it('leave other links alone', () => {
    expect(classicShareRedirect(at(''), '/')).toBeNull()
    expect(classicShareRedirect(at('?view=map', '#x'), '/')).toBeNull()
    expect(classicShareRedirect(at('?grocery='), '/')).toBeNull()
  })

  it('do nothing while this app is at /next/', () => {
    expect(classicShareRedirect({ pathname: '/next/', search: '?grocery=abc', hash: '' }, '/next/')).toBeNull()
  })
})
