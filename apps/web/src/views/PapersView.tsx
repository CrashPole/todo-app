// Papers: one research paper a day, picked by the `papers` Edge Function from OpenAlex and
// arXiv for the interests in Settings. Save puts it on the reading list; skip and "more like
// this" teach later picks. Everything from the sources is shown as plain text.
import { BookmarkPlus, Check, ExternalLink, RefreshCw, SkipForward, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  authorsText,
  FEEDBACK_NOTE,
  hasInterests,
  paperMeta,
  readAnswer,
  safeLink,
  snippet,
  SOURCE_LABEL,
  type PaperFeedback,
  type PaperPick,
} from '../lib/papers.ts'
import { savePaper, setPaperFeedback, useAppState } from '../lib/store.ts'
import { supabase } from '../lib/supabase.ts'

type Status =
  | { kind: 'loading' }
  | { kind: 'no-interests' }
  | { kind: 'none-found' }
  | { kind: 'unreachable' }
  | { kind: 'failed'; offline: boolean }
  | { kind: 'ok'; pick: PaperPick }

function NoInterests() {
  return (
    <div className="empty">
      <p>Tell Kuteos what you research, and it will pick one recent paper for you each day.</p>
      <p>
        <a className="ghost small" href="#settings">
          Add research interests in Settings
        </a>
      </p>
    </div>
  )
}

function PaperCard({ pick, onChange }: { pick: PaperPick; onChange: (pick: PaperPick) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const url = safeLink(pick.url)
  const authors = authorsText(pick.authors)
  const meta = paperMeta(pick)
  const abstract = snippet(pick.abstract)

  const choose = async (feedback: PaperFeedback) => {
    if (busy) return
    setBusy(true)
    if (feedback === 'saved') {
      const itemId = await savePaper(pick)
      if (itemId) onChange({ ...pick, feedback: 'saved', item_id: itemId })
    } else {
      const next = pick.feedback === feedback ? null : feedback
      if (await setPaperFeedback(pick.id, next)) onChange({ ...pick, feedback: next })
    }
    setBusy(false)
  }

  const saved = pick.feedback === 'saved' || !!pick.item_id
  return (
    <article className="article paper" aria-labelledby="paper-title">
      <h3 id="paper-title" className="paper-title">
        {url ? (
          <a className="article-title" href={url} target="_blank" rel="noreferrer noopener">
            {pick.title}
          </a>
        ) : (
          <span className="article-title">{pick.title}</span>
        )}
      </h3>
      {authors && <p className="small">{authors}</p>}
      {meta && <p className="muted small">{meta}</p>}
      {abstract.text && (
        <p className="article-body">
          {open && pick.abstract ? pick.abstract : abstract.text}{' '}
          {abstract.more && (
            <button type="button" className="ghost small" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? 'Less' : 'More'}
            </button>
          )}
        </p>
      )}
      <div className="article-actions">
        {url && (
          <a className="ghost small" href={url} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={14} />
            Read
          </a>
        )}
        {saved ? (
          <a className="ghost small" href="#reading">
            <Check size={14} />
            On your reading list
          </a>
        ) : (
          <button type="button" className="ghost small" disabled={busy} onClick={() => void choose('saved')}>
            <BookmarkPlus size={14} />
            Save
          </button>
        )}
        <button
          type="button"
          className="ghost small"
          aria-pressed={pick.feedback === 'more'}
          disabled={busy}
          onClick={() => void choose('more')}
        >
          <Sparkles size={14} />
          More like this
        </button>
        {!saved && (
          <button
            type="button"
            className="ghost small"
            aria-pressed={pick.feedback === 'skipped'}
            disabled={busy}
            onClick={() => void choose('skipped')}
          >
            <SkipForward size={14} />
            Skip
          </button>
        )}
      </div>
      {pick.feedback && <p className="muted small" role="status">{FEEDBACK_NOTE[pick.feedback]}</p>}
      <p className="muted small">Found on {SOURCE_LABEL[pick.source]}.</p>
    </article>
  )
}

export function PapersView() {
  const { profile, ready } = useAppState()
  const interests = profile?.research_interests ?? null
  // Known empty: the profile has loaded and holds nothing to search for.
  const empty = profile !== null && !hasInterests(interests)
  const [status, setStatus] = useState<Status>({ kind: 'loading' })

  const load = useCallback(async (isAlive: () => boolean = () => true) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus({ kind: 'failed', offline: true })
      return
    }
    setStatus({ kind: 'loading' })
    try {
      const { data, error } = await supabase.functions.invoke('papers', { body: {} })
      const answer = error ? null : readAnswer(data)
      if (!isAlive()) return
      if (!answer) setStatus({ kind: 'failed', offline: false })
      else if (answer.status === 'ok') setStatus({ kind: 'ok', pick: answer.pick })
      else setStatus({ kind: answer.status })
    } catch {
      if (isAlive()) setStatus({ kind: 'failed', offline: navigator.onLine === false })
    }
  }, [])

  useEffect(() => {
    if (empty || !ready) return
    let alive = true
    void load(() => alive)
    return () => {
      alive = false
    }
    // Ask again when the interests change in Settings.
  }, [empty, ready, interests, load])

  return (
    <section aria-labelledby="papers-heading">
      <div className="section-head">
        <h1 id="papers-heading" className="page-title">Today's paper</h1>
      </div>
      {empty || status.kind === 'no-interests' ? (
        <NoInterests />
      ) : status.kind === 'loading' ? (
        <p className="muted" aria-busy="true">
          Looking for today's paper…
        </p>
      ) : status.kind === 'none-found' ? (
        <p className="empty">
          No new papers on your interests in the last six months. Try broader words in{' '}
          <a href="#settings">Settings</a>.
        </p>
      ) : status.kind === 'failed' || status.kind === 'unreachable' ? (
        <div className="empty">
          <p>
            {status.kind === 'unreachable'
              ? "Couldn't reach OpenAlex or arXiv just now, so today's paper isn't picked yet."
              : status.offline
                ? "You're offline. Today's paper will show when you're back."
                : "Couldn't find today's paper right now."}
          </p>
          <p>
            <button type="button" className="ghost small" onClick={() => void load()}>
              <RefreshCw size={14} />
              Try again
            </button>
          </p>
        </div>
      ) : (
        <PaperCard pick={status.pick} onChange={(pick) => setStatus({ kind: 'ok', pick })} />
      )}
      <p className="muted small">A new paper each day from OpenAlex and arXiv, ranked by your research interests.</p>
    </section>
  )
}
