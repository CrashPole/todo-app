// Pages load in their own files so the app starts fast, but React.lazy shows "Loading…" the
// first time each page opens and then holds it for about 300 ms (React's reveal throttle),
// even when the file is already on the device. A view made here can be loaded ahead of time;
// once loaded it renders at once, with no loading step. App loads them all while idle.

import { lazy, useState, type ComponentType } from 'react'

export type LazyView<P extends object> = ComponentType<P> & { preload: () => Promise<void> }

export function lazyView<P extends object>(load: () => Promise<ComponentType<P>>): LazyView<P> {
  let loaded: ComponentType<P> | null = null
  let pending: Promise<void> | null = null
  const preload = () => {
    pending ??= load().then(
      (view) => {
        loaded = view
      },
      (err: unknown) => {
        pending = null
        throw err
      },
    )
    return pending
  }
  const Lazy = lazy(async () => {
    await preload()
    return { default: loaded as ComponentType<P> }
  }) as unknown as ComponentType<P>
  function View(props: P) {
    // Chosen once per mount, so a page that opened through Lazy isn't remounted when loading ends.
    const [Ready] = useState(() => loaded)
    return Ready ? <Ready {...props} /> : <Lazy {...props} />
  }
  return Object.assign(View, { preload })
}

/** Loads the views when the browser is idle, a little after start. Failures are left for later. */
export function preloadWhenIdle(views: readonly { preload: () => Promise<void> }[]): () => void {
  const run = () => {
    for (const view of views) view.preload().catch(() => undefined)
  }
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 4000 })
    return () => window.cancelIdleCallback(id)
  }
  const id = window.setTimeout(run, 1500)
  return () => window.clearTimeout(id)
}
