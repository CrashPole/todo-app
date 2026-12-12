import { describe, expect, it } from 'vitest'
import { appLanguage, appResults, createAppRecognition, type SpeechPlugin } from '../src/lib/appSpeech.ts'
import { readResults } from '../src/lib/voice.ts'

type Listener = (data: never) => void

function fakePlugin(options: { available?: boolean; permission?: string; afterRequest?: string } = {}) {
  const listeners = new Map<string, Listener>()
  const calls: string[] = []
  let permission = options.permission ?? 'granted'
  const plugin: SpeechPlugin = {
    available: async () => ({ available: options.available ?? true }),
    checkPermissions: async () => ({ speechRecognition: permission }),
    requestPermissions: async () => {
      calls.push('request')
      permission = options.afterRequest ?? permission
      return { speechRecognition: permission }
    },
    start: async (o) => void calls.push(`start ${o.language}`),
    stop: async () => {
      calls.push('stop')
      ;(listeners.get('listeningState') as (d: { status: string }) => void)?.({ status: 'stopped' })
    },
    addListener: (async (event: string, listener: Listener) => {
      listeners.set(event, listener)
      return { remove: async () => void listeners.delete(event) }
    }) as SpeechPlugin['addListener'],
  }
  const emit = (event: string, data: unknown) => (listeners.get(event) as ((d: unknown) => void) | undefined)?.(data)
  return { plugin, calls, emit, listeners }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function recognition(fake: ReturnType<typeof fakePlugin>) {
  const Recognition = createAppRecognition(async () => ({ SpeechRecognition: fake.plugin }))
  const r = new Recognition()
  const heard: string[] = []
  const errors: string[] = []
  let ended = 0
  r.onresult = (e) => void heard.push(readResults(e.results).interim)
  r.onerror = (e) => void errors.push(e.error)
  r.onend = () => void ended++
  return { r, heard, errors, ended: () => ended }
}

describe('live text in the iPhone app', () => {
  it('listens in an English Apple knows, else US English', () => {
    expect(appLanguage('en-GB')).toBe('en-GB')
    expect(appLanguage('en-NL')).toBe('en-US')
    expect(appLanguage('')).toBe('en-US')
  })

  it('reports words as still being heard, so a stretch keeps them when it ends', () => {
    expect(readResults(appResults('buy milk'))).toEqual({ finals: '', interim: 'buy milk' })
  })

  it('passes on the words heard and ends when the iPhone stops listening', async () => {
    const fake = fakePlugin()
    const t = recognition(fake)
    t.r.lang = 'en-GB'
    t.r.start()
    await settle()
    expect(fake.calls).toEqual(['start en-GB'])
    fake.emit('partialResults', { matches: ['call'] })
    fake.emit('partialResults', { matches: ['call the bank'] })
    expect(t.heard).toEqual(['call', 'call the bank'])
    fake.emit('listeningState', { status: 'stopped' })
    expect(t.ended()).toBe(1)
    // Late words after the end are ignored, and it ends only once.
    fake.emit('partialResults', { matches: ['late'] })
    fake.emit('listeningState', { status: 'stopped' })
    expect(t.heard).toHaveLength(2)
    expect(t.ended()).toBe(1)
  })

  it('stops the iPhone listening when asked', async () => {
    const fake = fakePlugin()
    const t = recognition(fake)
    t.r.start()
    await settle()
    t.r.stop()
    await settle()
    expect(fake.calls).toContain('stop')
    expect(t.ended()).toBe(1)
  })

  it('asks for permission once, and says so when it is refused', async () => {
    const asked = fakePlugin({ permission: 'prompt', afterRequest: 'granted' })
    const a = recognition(asked)
    a.r.start()
    await settle()
    expect(asked.calls).toEqual(['request', 'start en-US'])

    const refused = fakePlugin({ permission: 'prompt', afterRequest: 'denied' })
    const b = recognition(refused)
    b.r.start()
    await settle()
    expect(b.errors).toEqual(['not-allowed'])
    expect(b.ended()).toBe(1)
    expect(refused.calls).toEqual(['request'])
  })

  it('says when the iPhone has no speech recognition', async () => {
    const t = recognition(fakePlugin({ available: false }))
    t.r.start()
    await settle()
    expect(t.errors).toEqual(['service-not-allowed'])
    expect(t.ended()).toBe(1)
  })
})
