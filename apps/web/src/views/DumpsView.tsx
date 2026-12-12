import type { CaptureRow } from '@kuteos/core'
import { History, Keyboard, Play, Trash2 } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { PhotoGallery } from '../components/Photos.tsx'
import { CaptureError, CaptureStatus, ReReadButton, RetryButton } from '../components/Tray.tsx'
import { byNewest, dumpCount, isAudioOnly, isPhotoDump, whenLabel } from '../lib/logic.ts'
import { addTranscript, deleteCapture, loadOlderCaptures, recordingUrl, useAppState } from '../lib/store.ts'

/** Plays a voice dump's recording. The signed URL is fetched only when asked for. */
function RecordingPlayer({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle')

  async function load() {
    setStatus('loading')
    try {
      setUrl(await recordingUrl(path))
      setStatus('idle')
    } catch (error) {
      console.warn('Kuteos: could not load the recording', error)
      setStatus('error')
    }
  }

  if (url) {
    return (
      <audio
        className="dump-audio"
        controls
        autoPlay
        src={url}
        onError={() => {
          setUrl(null)
          setStatus('error')
        }}
      />
    )
  }
  return (
    <button type="button" className="ghost small" onClick={() => void load()} disabled={status === 'loading'}>
      <Play size={14} />
      {status === 'loading' ? 'Loading…' : status === 'error' ? "Couldn't load it. Try again" : 'Play recording'}
    </button>
  )
}

/** Deleting asks first, since the recording can't be brought back. */
function DeleteDump({ capture, unreviewed }: { capture: CaptureRow; unreviewed: number }) {
  const [asking, setAsking] = useState(false)
  const [withItems, setWithItems] = useState(false)
  const [busy, setBusy] = useState(false)

  if (!asking) {
    return (
      <button type="button" className="ghost small danger" onClick={() => setAsking(true)}>
        <Trash2 size={14} />
        Delete
      </button>
    )
  }

  async function confirm() {
    setBusy(true)
    const deleted = await deleteCapture(capture.id, withItems)
    if (!deleted) setBusy(false)
  }

  const items = unreviewed === 1 ? 'the 1 item from it' : `the ${unreviewed} items from it`
  return (
    <div className="dump-delete" role="group" aria-label="Delete this dump">
      <p>
        Delete this dump
        {capture.audio_path
          ? ' and its recording'
          : capture.image_paths?.length
            ? capture.image_paths.length === 1
              ? ' and its photo'
              : ' and its photos'
            : ''}
        ? This can't be undone. Items already sorted from it are kept.
      </p>
      {unreviewed > 0 ? (
        <label>
          <input type="checkbox" checked={withItems} onChange={(e) => setWithItems(e.target.checked)} />
          Also delete {items} still waiting in "Just sorted"
        </label>
      ) : null}
      <div className="dump-delete-actions">
        <button type="button" className="ghost small" onClick={() => setAsking(false)} disabled={busy}>
          Cancel
        </button>
        <button type="button" className="primary danger" onClick={() => void confirm()} disabled={busy}>
          {busy ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </div>
  )
}

/**
 * A recording kept without words (the browser couldn't listen along): play it, type
 * what was said, and it is sorted like any other dump.
 */
function AddWords({ capture }: { capture: CaptureRow }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  if (!open) {
    return (
      <button type="button" className="ghost small" onClick={() => setOpen(true)}>
        <Keyboard size={14} />
        Type what you said
      </button>
    )
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const saved = await addTranscript(capture.id, text)
    // Once saved the dump has words, so this form goes away with it.
    if (!saved) setBusy(false)
  }

  return (
    <form className="dump-words" onSubmit={(e) => void save(e)}>
      <label className="field">
        <span>What you said</span>
        <textarea
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Play the recording and type it here"
          disabled={busy}
          autoFocus
        />
      </label>
      <div className="dump-delete-actions">
        <button type="button" className="ghost small" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={busy || !text.trim()}>
          {busy ? 'Saving…' : 'Save and sort'}
        </button>
      </div>
    </form>
  )
}

function DumpRaw({ capture }: { capture: CaptureRow }) {
  const href = capture.url && /^https?:\/\//.test(capture.url) ? capture.url : null
  const note = capture.raw_text ?? capture.transcript ?? ''
  if (isPhotoDump(capture)) {
    // What was read off the page, then anything typed with the photos.
    if (!capture.transcript) return note ? <p className="raw">{note}</p> : null
    return (
      <div className="raw">
        {capture.transcript}
        {capture.raw_text ? <p className="raw-note">{capture.raw_text}</p> : null}
      </div>
    )
  }
  if (href) {
    return (
      <div className="raw">
        <a href={href} target="_blank" rel="noreferrer noopener">
          {href}
        </a>
        {note && note.trim() !== href ? <p className="raw-note">{note}</p> : null}
      </div>
    )
  }
  const text = note || capture.url || ''
  return text ? <p className="raw">{text}</p> : null
}

function DumpCard({
  capture,
  itemCount,
  unreviewed,
}: {
  capture: CaptureRow
  itemCount: number
  unreviewed: number
}) {
  const spoken = capture.source === 'voice'
  const isLink = capture.source === 'link' || capture.source === 'share'
  const hasRaw = Boolean(capture.raw_text || capture.transcript || capture.url)
  const audioOnly = isAudioOnly(capture)
  const photoPaths = capture.image_paths ?? []
  const photographed = isPhotoDump(capture)
  return (
    <article className="dump-card">
      <header>
        <time dateTime={capture.created_at}>{whenLabel(capture.created_at)}</time>
        <CaptureStatus capture={capture} itemCount={itemCount} />
      </header>
      {photoPaths.length ? <PhotoGallery paths={photoPaths} layout="card" /> : null}
      {capture.summary ? (
        <>
          <p className="summary">{capture.summary}</p>
          {hasRaw && (
            <details>
              <summary>
                {spoken ? 'What you said' : isLink ? 'Saved link' : photographed ? 'What the page says' : 'What you wrote'}
              </summary>
              <DumpRaw capture={capture} />
            </details>
          )}
        </>
      ) : hasRaw ? (
        <DumpRaw capture={capture} />
      ) : spoken ? (
        <p className="muted small">No words, just the recording.</p>
      ) : null}
      {/* An audio-only dump's old error ("can't be sorted yet") is answered by typing the words. */}
      {audioOnly ? null : <CaptureError capture={capture} />}
      <div className="dump-card-foot">
        <RetryButton capture={capture} />
        <ReReadButton capture={capture} keptCount={Math.max(0, itemCount - unreviewed)} />
        {capture.audio_path ? <RecordingPlayer path={capture.audio_path} /> : null}
        {audioOnly ? <AddWords capture={capture} /> : null}
        <DeleteDump capture={capture} unreviewed={unreviewed} />
      </div>
    </article>
  )
}

export function DumpsView() {
  const { captures, olderCaptures, items, ready } = useAppState()
  const [loadingOlder, setLoadingOlder] = useState(false)
  const sorted = useMemo(() => [...captures].sort(byNewest), [captures])
  const counts = useMemo(() => {
    const all = new Map<string, number>()
    const waiting = new Map<string, number>()
    for (const i of items) {
      if (!i.capture_id) continue
      all.set(i.capture_id, (all.get(i.capture_id) ?? 0) + 1)
      if (!i.reviewed) waiting.set(i.capture_id, (waiting.get(i.capture_id) ?? 0) + 1)
    }
    return { all, waiting }
  }, [items])

  async function loadOlder() {
    setLoadingOlder(true)
    await loadOlderCaptures()
    setLoadingOlder(false)
  }

  return (
    <section className="dumps-view" aria-labelledby="dumps-heading">
      <div className="section-head">
        <h1 id="dumps-heading" className="page-title">Dumps</h1>
        <span className="muted small">{dumpCount(captures.length, olderCaptures)}</span>
      </div>
      {sorted.length === 0 && ready && <p className="empty">Your brain dumps will be kept here.</p>}
      <div className="dump-list">
        {sorted.map((c) => (
          <DumpCard
            key={c.id}
            capture={c}
            itemCount={counts.all.get(c.id) ?? 0}
            unreviewed={counts.waiting.get(c.id) ?? 0}
          />
        ))}
      </div>
      {olderCaptures > 0 && sorted.length > 0 ? (
        <div className="dump-more">
          <button type="button" className="ghost" onClick={() => void loadOlder()} disabled={loadingOlder}>
            <History size={16} />
            {loadingOlder ? 'Loading…' : `Load older (${olderCaptures} more)`}
          </button>
        </div>
      ) : null}
    </section>
  )
}
