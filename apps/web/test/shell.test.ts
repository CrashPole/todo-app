import { describe, expect, it } from 'vitest'
import { isWebsite } from '../src/lib/shell.ts'

describe('which copy of the app this is', () => {
  it('is the website at kuteos.com, in a browser or loaded live by the apps', () => {
    expect(isWebsite({ protocol: 'https:', hostname: 'kuteos.com' })).toBe(true)
  })

  it('is the website on a local dev server', () => {
    expect(isWebsite({ protocol: 'http:', hostname: 'localhost' })).toBe(true)
  })

  it('is a bundled copy inside an older install of the iPhone or desktop app', () => {
    expect(isWebsite({ protocol: 'capacitor:', hostname: 'localhost' })).toBe(false)
    expect(isWebsite({ protocol: 'tauri:', hostname: 'localhost' })).toBe(false)
    expect(isWebsite({ protocol: 'http:', hostname: 'tauri.localhost' })).toBe(false)
  })
})
