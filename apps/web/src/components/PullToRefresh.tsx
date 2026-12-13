import { RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { pullAllowed, pullReady, pullShown, PULL_TRIGGER } from '../lib/pull.ts'
import { updateBeforeReload } from '../lib/update.ts'

const OPEN_WINDOWS = '[role="dialog"], [aria-modal="true"], dialog[open], .search-backdrop'

/** Pull down from the top of any page, on a touch screen, to reload the app with its newest version. */
export function PullToRefresh() {
  const [shown, setShown] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  // A new version was found and is downloading: the reload waits for it.
  const [updating, setUpdating] = useState(false)
  const shownRef = useRef(0)

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return
    let startY: number | null = null
    let startX = 0
    let busy = false
    const show = (value: number) => {
      shownRef.current = value
      setShown(value)
    }
    const onStart = (e: TouchEvent) => {
      if (busy || e.touches.length !== 1) return
      const allowed = pullAllowed({
        scrollY: window.scrollY,
        windowOpen: Boolean(document.querySelector(OPEN_WINDOWS)),
        target: e.target instanceof Element ? e.target : null,
      })
      startY = allowed ? e.touches[0].clientY : null
      startX = e.touches[0].clientX
    }
    const onMove = (e: TouchEvent) => {
      if (startY === null || busy) return
      const dy = e.touches[0].clientY - startY
      const dx = Math.abs(e.touches[0].clientX - startX)
      if (dy <= 0 || window.scrollY > 0 || (shownRef.current === 0 && dx > dy)) {
        // Back up, sideways (the sub-tabs scroll that way), or the page scrolled: not a pull.
        startY = null
        show(0)
        return
      }
      const next = pullShown(dy)
      if (next > 0) {
        // Keep the page (and Safari's bounce) still while the circle follows the finger.
        if (e.cancelable) e.preventDefault()
        show(next)
      }
    }
    const onEnd = () => {
      if (startY === null || busy) return
      startY = null
      if (!pullReady(shownRef.current)) return show(0)
      busy = true
      setRefreshing(true)
      show(PULL_TRIGGER)
      // Look for a newer version first and, if one is downloading, let it arrive, so the
      // reload brings it. (Once it's in charge the app may reload by itself; that's fine.)
      void updateBeforeReload(() => setUpdating(true)).then(() => window.location.reload())
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [])

  if (!shown && !refreshing) return null
  const ready = pullReady(shown)
  return (
    <div className="pull-refresh" style={{ transform: `translate(-50%, ${shown - 44}px)` }} aria-hidden={!refreshing}>
      <span className={['pull-refresh-dot', ready || refreshing ? 'ready' : ''].filter(Boolean).join(' ')}>
        <RefreshCw
          size={18}
          className={refreshing ? 'spin' : undefined}
          style={refreshing ? undefined : { transform: `rotate(${(shown / PULL_TRIGGER) * 300}deg)` }}
        />
      </span>
      {updating ? (
        <span className="pull-refresh-note" role="status">
          Getting the new version…
        </span>
      ) : refreshing ? (
        <span className="sr-only" role="status">
          Refreshing
        </span>
      ) : null}
    </div>
  )
}
