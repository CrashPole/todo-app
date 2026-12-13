import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { lazyView } from '../src/lib/lazyView.tsx'

const Hello = ({ name }: { name: string }) => createElement('p', null, `Hello ${name}`)

describe('lazyView', () => {
  it('loads once, however often it is asked', async () => {
    const load = vi.fn(async () => Hello)
    const View = lazyView(load)
    await Promise.all([View.preload(), View.preload()])
    await View.preload()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('renders at once after loading, with no loading step', async () => {
    const View = lazyView(async () => Hello)
    await View.preload()
    expect(renderToString(createElement(View, { name: 'Kuteos' }))).toBe('<p>Hello Kuteos</p>')
  })

  it('tries again after a failed load', async () => {
    let fail = true
    const View = lazyView(async () => {
      if (fail) throw new Error('offline')
      return Hello
    })
    await expect(View.preload()).rejects.toThrow('offline')
    fail = false
    await View.preload()
    expect(renderToString(createElement(View, { name: 'again' }))).toBe('<p>Hello again</p>')
  })
})
