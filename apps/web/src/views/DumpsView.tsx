import type { CaptureRow } from '@kuteos/core'
import { useMemo } from 'react'
import { CaptureStatus, RetryButton } from '../components/Tray.tsx'
import { byNewest, whenLabel } from '../lib/logic.ts'
import { useAppState } from '../lib/store.ts'

function DumpCard({ capture, itemCount }: { capture: CaptureRow; itemCount: number }) {
  const raw = capture.raw_text ?? capture.transcript ?? capture.url ?? ''
  return (
    <article className="dump-card">
      <header>
        <time dateTime={capture.created_at}>{whenLabel(capture.created_at)}</time>
        <CaptureStatus capture={capture} itemCount={itemCount} />
      </header>
      {capture.summary ? (
        <>
          <p className="summary">{capture.summary}</p>
          {raw && (
            <details>
              <summary>What you wrote</summary>
              <p className="raw">{raw}</p>
            </details>
          )}
        </>
      ) : (
        <p className="raw">{raw}</p>
      )}
      {capture.status === 'failed' && capture.error && <p className="muted small">{capture.error}</p>}
      <RetryButton capture={capture} />
    </article>
  )
}

export function DumpsView() {
  const { captures, items, ready } = useAppState()
  const sorted = useMemo(() => [...captures].sort(byNewest), [captures])
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const i of items) if (i.capture_id) map.set(i.capture_id, (map.get(i.capture_id) ?? 0) + 1)
    return map
  }, [items])

  return (
    <section aria-labelledby="dumps-heading">
      <div className="section-head">
        <h2 id="dumps-heading">Dumps</h2>
        <span className="muted small">{captures.length ? `${captures.length} so far` : ''}</span>
      </div>
      {sorted.length === 0 && ready && <p className="empty">Your brain dumps will be kept here.</p>}
      <div className="dump-list">
        {sorted.map((c) => (
          <DumpCard key={c.id} capture={c} itemCount={counts.get(c.id) ?? 0} />
        ))}
      </div>
    </section>
  )
}
