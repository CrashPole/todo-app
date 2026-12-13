// Dumps still being sorted, and the tray of new items from your dumps: the newest few, one
// line each, to keep or remove at a glance, with a toggle to rename, move to another category
// or kind, or set a due date, person or priority. Reviewing is optional: new tasks are already
// on the To do list with a "New" mark.
//
// Each page has its own tray for the kinds that live there (KIND_PLACES): To do shows new
// to-dos only, with one line saying where the rest went; quotes wait on Quotes, articles on
// Read, and so on. Removing an item from a tray deletes it (with Undo), so it only ever
// shows items that belong on the page it is on.
import type { CaptureRow, ItemRow } from '@kuteos/core'
import { Check, ChevronDown, CloudOff, ExternalLink, LoaderCircle, RotateCw, Trash2 } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import {
  byNewest,
  canReRead,
  captureState,
  isAudioOnly,
  isPhotoDump,
  linkHost,
  newElsewhere,
  retryLabel,
  TRAY_PREVIEW,
  waitingNote,
} from '../lib/logic.ts'
import { outboxLabel } from '../lib/outbox.ts'
import { trayGroups } from '../lib/photo.ts'
import {
  acceptItems,
  deleteItem,
  flushOutbox,
  reReadCapture,
  setCategoryStatus,
  sortCapture,
  updateItem,
  useAppState,
} from '../lib/store.ts'
import { CategoryPicker, categoryById, DetailFields, KindPicker, ItemMeta } from './Item.tsx'
import { PhotoGallery } from './Photos.tsx'
import { LinkList } from './Related.tsx'

/** The sorter filed this item under a category it is only suggesting: add or dismiss it in one tap. */
function SuggestedCategoryHint({ item }: { item: ItemRow }) {
  const { categories } = useAppState()
  const category = categoryById(categories, item.category_id)
  if (category?.status !== 'suggested') return null
  const what = category.scope === 'reading' ? 'reading category' : 'category'
  return (
    <p className="suggest-hint">
      New {what} <strong>{category.name}</strong>
      <button type="button" className="link" onClick={() => void setCategoryStatus(category.id, 'active')}>
        Add it
      </button>
      <button type="button" className="link muted" onClick={() => void setCategoryStatus(category.id, 'archived')}>
        Dismiss
      </button>
    </p>
  )
}

/** A quiet link line for articles and jobs in the tray. */
function ItemLinkLine({ item }: { item: ItemRow }) {
  const data = item.data ?? {}
  const url = typeof data.url === 'string' && /^https?:\/\//.test(data.url) ? data.url : null
  if (!url) return null
  const label =
    [data.company, data.site, data.author, data.location]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .slice(0, 2)
      .join(' · ') || linkHost(url)
  return (
    <p className="tray-link">
      <a href={url} target="_blank" rel="noreferrer noopener">
        <ExternalLink size={12} aria-hidden="true" />
        <span>{label}</span>
      </a>
    </p>
  )
}

export function CaptureStatus({ capture, itemCount }: { capture: CaptureRow; itemCount: number }) {
  const { sorting } = useAppState()
  const s = captureState(capture, Boolean(sorting[capture.id]), itemCount)
  return (
    <span className={`pill pill-${s.tone}`}>
      {s.tone === 'busy' && <LoaderCircle size={13} className="spin" aria-hidden="true" />}
      {s.label}
    </span>
  )
}

export function RetryButton({ capture }: { capture: CaptureRow }) {
  const { sorting } = useAppState()
  const s = captureState(capture, Boolean(sorting[capture.id]), 0)
  if (!s.canRetry) return null
  return (
    <button type="button" className="ghost small" onClick={() => void sortCapture(capture.id)}>
      <RotateCw size={14} />
      {retryLabel(capture)}
    </button>
  )
}

/**
 * Sends a finished photo dump back to be read again, within the daily limit.
 * Runs at once when nothing from it has been kept yet; asks first if some items were already kept.
 */
export function ReReadButton({
  capture,
  keptCount = 0,
  compact = false,
}: {
  capture: CaptureRow
  keptCount?: number
  compact?: boolean
}) {
  const { sorting } = useAppState()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = Boolean(sorting[capture.id])
  if (!canReRead(capture, inFlight)) return null

  async function run() {
    setBusy(true)
    const ok = await reReadCapture(capture.id)
    if (!ok) setBusy(false)
    else setAsking(false)
  }

  if (asking) {
    return (
      <div className="dump-reread" role="group" aria-label="Read these photos again">
        <p>
          Read {capture.image_paths?.length === 1 ? 'this photo' : 'these photos'} again? Items you already kept stay;
          any still marked New are replaced. Counts toward today&apos;s sort limit.
        </p>
        <div className="dump-delete-actions">
          <button type="button" className="ghost small" onClick={() => setAsking(false)} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={() => void run()} disabled={busy}>
            {busy ? 'Starting…' : 'Read again'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <button
      type="button"
      className={compact ? 'ghost small tray-reread' : 'ghost small'}
      onClick={() => {
        if (keptCount > 0) setAsking(true)
        else void run()
      }}
      disabled={busy}
    >
      <RotateCw size={14} />
      {busy ? 'Starting…' : 'Read again'}
    </button>
  )
}

/** Why a dump isn't sorted. A failure is often technical, so it stays folded away. */
export function CaptureError({ capture }: { capture: CaptureRow }) {
  const note = waitingNote(capture)
  if (note) return <p className="muted small">{note}</p>
  if (capture.status !== 'failed' || !capture.error) return null
  return (
    <details className="capture-error">
      <summary>Details</summary>
      <p>{capture.error}</p>
    </details>
  )
}

/** Dumps waiting on this device to upload, then dumps that haven't finished sorting. */
export function PendingCaptures() {
  const { captures, outbox } = useAppState()
  const pending = useMemo(
    () => captures.filter((c) => c.status !== 'done' && !isAudioOnly(c)).sort(byNewest).slice(0, 5),
    [captures],
  )
  if (!pending.length && !outbox.length) return null
  return (
    <section className="pending" aria-label="Dumps being sorted">
      {outbox.map((o) => (
        <div key={o.client_id} className="pending-row">
          <p className="pending-text">
            {outboxLabel(o)}
          </p>
          <div className="pending-foot">
            <span className="pill pill-waiting" title={o.last_error ?? undefined}>
              <CloudOff size={13} aria-hidden="true" />
              Waiting to upload
            </span>
            <button type="button" className="ghost small" onClick={() => void flushOutbox()}>
              <RotateCw size={14} />
              Try now
            </button>
          </div>
        </div>
      ))}
      {pending.map((c) => (
        <div key={c.id} className="pending-row">
          <p className="pending-text">
            {c.raw_text ?? c.transcript ?? c.url ?? (isPhotoDump(c) ? 'Photo dump' : 'Voice dump')}
          </p>
          <div className="pending-foot">
            <CaptureStatus capture={c} itemCount={0} />
            <RetryButton capture={c} />
          </div>
          <CaptureError capture={c} />
        </div>
      ))}
    </section>
  )
}

function TrayItem({ item }: { item: ItemRow }) {
  const [title, setTitle] = useState(item.title)
  const [last, setLast] = useState(item.title)
  const [more, setMore] = useState(false)
  const detailsId = useId()
  if (item.title !== last) {
    setLast(item.title)
    setTitle(item.title)
  }
  const saveTitle = () => {
    const next = title.trim()
    if (!next) setTitle(item.title)
    else if (next !== item.title) void updateItem(item.id, { title: next })
  }
  return (
    <li className="tray-item">
      <div className="tray-row">
        <button
          type="button"
          className="tray-main"
          aria-expanded={more}
          aria-controls={detailsId}
          onClick={() => setMore((v) => !v)}
        >
          <span className="tray-name">{item.title}</span>
          <ItemMeta item={item} showCategory />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={`Delete "${item.title}"`}
          title="Delete (you can undo)"
          onClick={() => void deleteItem(item.id)}
        >
          <Trash2 size={17} />
        </button>
        <button type="button" className="keep" aria-label={`Keep "${item.title}"`} onClick={() => void acceptItems([item.id])}>
          <Check size={16} strokeWidth={2.4} />
          Keep
        </button>
      </div>
      <ItemLinkLine item={item} />
      <SuggestedCategoryHint item={item} />
      {more && (
        <div id={detailsId} className="tray-details" role="group" aria-label={`Edit "${item.title}"`}>
          <label className="field">
            <span>Title</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </label>
          {item.body && <p className="tray-body">{item.body}</p>}
          <div className="chips">
            <CategoryPicker item={item} />
            <KindPicker item={item} />
          </div>
          <div className="editor-grid tray-fields">
            <DetailFields item={item} />
          </div>
          <LinkList item={item} />
          <div className="tray-detail-actions">
            <button type="button" className="ghost small" onClick={() => setMore(false)}>
              <ChevronDown size={14} className="flip" aria-hidden="true" />
              Close
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

export function Tray({ kinds, elsewhere: showElsewhere = false }: { kinds: readonly string[]; elsewhere?: boolean }) {
  const { items, captures } = useAppState()
  const [showAll, setShowAll] = useState(false)
  const kindsKey = kinds.join(',')
  const unreviewed = useMemo(
    () => items.filter((i) => !i.reviewed && kinds.includes(i.kind)).sort(byNewest),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, kindsKey],
  )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const elsewhere = useMemo(() => (showElsewhere ? newElsewhere(items, kinds) : []), [items, kindsKey, showElsewhere])
  const shown = useMemo(() => (showAll ? unreviewed : unreviewed.slice(0, TRAY_PREVIEW)), [unreviewed, showAll])
  const groups = useMemo(() => trayGroups(shown, captures), [shown, captures])
  const hidden = unreviewed.length - shown.length
  const anyTasks = unreviewed.some((i) => i.kind === 'task')
  const keptByCapture = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of items) {
      if (item.reviewed && item.capture_id) map.set(item.capture_id, (map.get(item.capture_id) ?? 0) + 1)
    }
    return map
  }, [items])
  const elsewhereLine = elsewhere.length > 0 && (
    <p className="tray-elsewhere muted small">
      {unreviewed.length ? 'Also from your dumps: ' : 'New from your dumps, waiting in their places: '}
      {elsewhere.map((e, i) => (
        <span key={e.kind}>
          {i > 0 && ' · '}
          <a href={e.href}>
            {e.what} in {e.label}
          </a>
        </span>
      ))}
    </p>
  )
  if (!unreviewed.length) return elsewhereLine || null
  return (
    <section className="tray" aria-labelledby="tray-heading">
      <div className="section-head">
        <h2 id="tray-heading">
          New from your dumps <span className="count">{unreviewed.length}</span>
        </h2>
        {unreviewed.length > 1 && (
          <button type="button" className="ghost small" onClick={() => void acceptItems(unreviewed.map((i) => i.id))}>
            <Check size={14} />
            Keep all
          </button>
        )}
      </div>
      {anyTasks && <p className="tray-note muted small">New tasks are already on your list below. Keep or fix them here, or as you go.</p>}
      {groups.map((group, index) =>
        group.kind === 'photo' ? (
          <div key={group.capture.id} className="tray-photo-group">
            <aside className="tray-photo-aside" aria-label="Paper note photos">
              <PhotoGallery paths={group.capture.image_paths ?? []} layout="tray" />
              <div className="tray-photo-meta">
                <span className="muted small">Tap photo to zoom</span>
                <ReReadButton capture={group.capture} keptCount={keptByCapture.get(group.capture.id) ?? 0} compact />
              </div>
            </aside>
            <ul className="tray-list">
              {group.items.map((item) => (
                <TrayItem key={item.id} item={item} />
              ))}
            </ul>
          </div>
        ) : (
          <ul key={`plain-${index}`} className="tray-list">
            {group.items.map((item) => (
              <TrayItem key={item.id} item={item} />
            ))}
          </ul>
        ),
      )}
      {elsewhereLine}
      {(hidden > 0 || showAll) && unreviewed.length > TRAY_PREVIEW && (
        <button type="button" className="ghost small tray-all" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
          <ChevronDown size={14} className={showAll ? 'flip' : undefined} aria-hidden="true" />
          {showAll ? 'Show fewer' : `Show all ${unreviewed.length}`}
        </button>
      )}
    </section>
  )
}
