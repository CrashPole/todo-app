// The desktop app's settings have to agree with the web app it wraps.
import { describe, expect, it } from 'vitest'
import conf from '../../desktop/src-tauri/tauri.conf.json?raw'
import entitlements from '../../desktop/src-tauri/Entitlements.plist?raw'
import infoPlist from '../../desktop/src-tauri/Info.plist?raw'
import rust from '../../desktop/src-tauri/src/main.rs?raw'
import { CAPTURE_EVENT, isDesktop } from '../src/lib/desktop.ts'
import { SUPABASE_URL } from '../src/lib/supabase.ts'

describe('the desktop app', () => {
  it('may talk to Supabase, live updates included', () => {
    const csp: string = JSON.parse(conf).app.security.csp
    const connect = csp.split(';').find((part) => part.trim().startsWith('connect-src'))
    expect(connect).toContain(SUPABASE_URL)
    expect(connect).toContain(SUPABASE_URL.replace('https:', 'wss:'))
  })

  it('allows local photo previews and declares camera access on Mac', () => {
    const csp: string = JSON.parse(conf).app.security.csp
    const img = csp.split(';').find((part) => part.trim().startsWith('img-src'))
    expect(img).toContain('blob:')
    expect(entitlements).toContain('com.apple.security.device.camera')
    expect(infoPlist).toContain('NSCameraUsageDescription')
  })

  it('sends the event the dump box listens for', () => {
    expect(rust).toContain(`new Event('${CAPTURE_EVENT}')`)
  })

  it('is not what tests run in', () => {
    expect(isDesktop).toBe(false)
  })
})

describe('links that ask for a new window', () => {
  it('go to the browser instead of being dropped', () => {
    expect(rust).toContain('.on_new_window(move |url, _features| {')
    expect(rust).toMatch(/on_new_window[\s\S]*opens_in_browser\(&url\)[\s\S]*open_url\(url\.as_str\(\)[\s\S]*NewWindowResponse::Deny/)
  })
})
