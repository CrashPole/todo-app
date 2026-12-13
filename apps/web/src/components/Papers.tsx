// Shared scientific papers components and hook: used by Today's "Scientific articles" section
// and Read > Papers (#papers). Caches today's pick + recent unskipped picks on this device so
// Today renders right away, and syncs feedback (save, skip, more like this) between views.
import { BookmarkPlus, Check, ExternalLink, RefreshCw, SkipForward, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  authorsText,
  FEEDBACK_NOTE,
  freshMiss,
  hasInterests,
  paperMeta,
  readAnswer,
  safeLink,
  snippet,
  SOURCE_LABEL,
  type PaperFeedback,
  type PaperPick,
} from '../lib/papers.ts'
import { habitToday, savePaper, setPaperFeedback, useAppState } from '../lib/store.ts'
import { supabase } from '../lib/supabase.ts'

const PICK_COLUMNS =
  'id,local_date,source,source_id,title,authors,venue,abstract,url,published_on,open_access,feedback,item_id'
const PAPERS_CACHE_PREFIX = 'kuteos.papers.v1:'
const PAPERS_REFRESH_MS = 30 * 60_000
const PAPERS_EVENT = 'kuteos:papers'
const PAPERS_MISS_PREFIX = 'kuteos.papers.miss.v1:'

function readMiss(userId: string, today: string, interests: string) {
  try {
    return freshMiss(JSON.parse(localStorage.getItem(PAPERS_MISS_PREFIX + userId) ?? 'null'), today, interests, Date.now())
  } catch {
    return null
  }
}

function writeMiss(userId: string, entry: { date: string; interests: string; kind: 'none-found' | 'unreachable' } | null): void {
  try {
    if (entry) localStorage.setItem(PAPERS_MISS_PREFIX + userId, JSON.stringify({ ...entry, at: Date.now() }))
    else localStorage.removeItem(PAPERS_MISS_PREFIX + userId)
  } catch {
    // Private mode or storage full.
  }
}

export type PapersStatus =
  | { kind: 'loading'; recent: PaperPick[] }
  | { kind: 'no-interests' }
  | { kind: 'none-found'; recent: PaperPick[] }
  | { kind: 'unreachable'; recent: PaperPick[] }
  | { kind: 'failed'; offline: boolean; recent: PaperPick[] }
  | { kind: 'ok'; pick: PaperPick; recent: PaperPick[] }

interface CachedPapers {
  date: string
  interests: string
  fetchedAt: number
  pick: PaperPick
  recent: PaperPick[]
}

function readPickRow(row: unknown): PaperPick | null {
  const answer = readAnswer({ status: 'ok', pick: row })
  return answer?.status === 'ok' ? answer.pick : null
}

function mergePicks(todayPick: PaperPick | null, recent: readonly PaperPick[]): PaperPick[] {
  const seen = new Set<string>()
  const out: PaperPick[] = []
  for (const p of [todayPick, ...recent]) {
    if (!p || seen.has(p.id)) continue
    seen.add(p.id)
    out.push(p)
  }
  return out
}

function readCache(userId: string, today: string, interests: string): CachedPapers | null {
  try {
    const raw = JSON.parse(localStorage.getItem(`${PAPERS_CACHE_PREFIX}${userId}`) ?? 'null') as Partial<CachedPapers> | null
    if (!raw || raw.date !== today || raw.interests !== interests) return null
    const pick = readPickRow(raw.pick)
    if (!pick) return null
    const recent = Array.isArray(raw.recent) ? raw.recent.map(readPickRow).filter((p): p is PaperPick => p !== null) : []
    const fetchedAt = typeof raw.fetchedAt === 'number' && Number.isFinite(raw.fetchedAt) ? raw.fetchedAt : 0
    return { date: today, interests, fetchedAt, pick, recent }
  } catch {
    return null
  }
}

function writeCache(userId: string, entry: CachedPapers): void {
  try {
    localStorage.setItem(`${PAPERS_CACHE_PREFIX}${userId}`, JSON.stringify(entry))
  } catch {
    // Private mode or storage full.
  }
}

async function fetchRecentPicks(): Promise<PaperPick[]> {
  try {
    const { data, error } = await supabase
      .from('paper_picks')
      .select(PICK_COLUMNS)
      .or('feedback.is.null,feedback.neq.skipped')
      .order('local_date', { ascending: false })
      .limit(5)
    if (error || !Array.isArray(data)) return []
    return data.map(readPickRow).filter((p): p is PaperPick => p !== null)
  } catch {
    return []
  }
}

export function usePapers() {
  const { userId, profile, ready } = useAppState()
  const interests = (profile?.research_interests ?? '').trim()
  const today = habitToday()
  const empty = profile !== null && !hasInterests(interests)
  const [status, setStatus] = useState<PapersStatus>(() => {
    if (userId && interests) {
      const cached = readCache(userId, today, interests)
      if (cached) return { kind: 'ok', pick: cached.pick, recent: cached.recent }
    }
    return { kind: 'loading', recent: [] }
  })

  const load = useCallback(
    async (isAlive: () => boolean = () => true, force = false) => {
      const cached = userId && interests ? readCache(userId, today, interests) : null
      if (cached) {
        setStatus({ kind: 'ok', pick: cached.pick, recent: cached.recent })
        if (!force && Date.now() - cached.fetchedAt < PAPERS_REFRESH_MS) return
      }
      const miss = !cached && !force && userId && interests ? readMiss(userId, today, interests) : null
      if (miss) {
        setStatus((prev) => ({ kind: miss.kind, recent: 'recent' in prev ? prev.recent : [] }))
        return
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (!cached) setStatus({ kind: 'failed', offline: true, recent: [] })
        return
      }
      if (!cached) {
        setStatus((prev) => ({ kind: 'loading', recent: 'recent' in prev ? prev.recent : [] }))
      }
      try {
        const [{ data, error }, recent] = await Promise.all([
          supabase.functions.invoke('papers', { body: {} }),
          fetchRecentPicks(),
        ])
        const answer = error ? null : readAnswer(data)
        if (!isAlive()) return
        if (!answer) {
          if (!cached) setStatus({ kind: 'failed', offline: false, recent })
          return
        }
        if (answer.status === 'ok') {
          const allRecent = mergePicks(answer.pick, recent)
          if (userId && interests) {
            writeCache(userId, { date: today, interests, fetchedAt: Date.now(), pick: answer.pick, recent: allRecent })
            writeMiss(userId, null)
          }
          setStatus({ kind: 'ok', pick: answer.pick, recent: allRecent })
        } else if (answer.status === 'no-interests') {
          setStatus({ kind: 'no-interests' })
        } else {
          if (userId && interests) writeMiss(userId, { date: today, interests, kind: answer.status })
          setStatus({ kind: answer.status, recent })
        }
      } catch {
        if (isAlive() && !cached) setStatus({ kind: 'failed', offline: navigator.onLine === false, recent: [] })
      }
    },
    [userId, interests, today],
  )

  useEffect(() => {
    if (empty || !ready) return
    let alive = true
    void load(() => alive)
    const onSync = () => {
      if (!alive || !userId || !interests) return
      const cached = readCache(userId, today, interests)
      if (cached) setStatus({ kind: 'ok', pick: cached.pick, recent: cached.recent })
    }
    window.addEventListener(PAPERS_EVENT, onSync)
    return () => {
      alive = false
      window.removeEventListener(PAPERS_EVENT, onSync)
    }
  }, [empty, ready, userId, interests, today, load])

  const updatePick = useCallback(
    (updated: PaperPick) => {
      setStatus((prev) => {
        if (prev.kind === 'no-interests') return prev
        const nextRecent = prev.recent
          .map((p) => (p.id === updated.id ? updated : p))
          .filter((p) => p.id === (prev.kind === 'ok' ? prev.pick.id : null) || p.feedback !== 'skipped')
        if (prev.kind === 'ok') {
          const nextPick = prev.pick.id === updated.id ? updated : prev.pick
          if (userId && interests) {
            writeCache(userId, { date: today, interests, fetchedAt: Date.now(), pick: nextPick, recent: nextRecent })
            window.dispatchEvent(new Event(PAPERS_EVENT))
          }
          return { kind: 'ok', pick: nextPick, recent: nextRecent }
        }
        return { ...prev, recent: nextRecent }
      })
    },
    [userId, interests, today],
  )

  return { status, empty, reload: () => void load(() => true, true), updatePick }
}

export function PaperCard({
  pick,
  onChange,
  compact = false,
}: {
  pick: PaperPick
  onChange: (pick: PaperPick) => void
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const url = safeLink(pick.url)
  const authors = authorsText(pick.authors)
  const meta = paperMeta(pick)
  const abstract = snippet(pick.abstract, compact ? 180 : undefined)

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
    <article className="article paper">
      <h3 className="paper-title">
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
            Saved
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
      {!compact && <p className="muted small">Found on {SOURCE_LABEL[pick.source]}.</p>}
    </article>
  )
}

/** Scientific articles section on Today: today's paper pick plus recent unskipped picks. */
export function PapersTile() {
  const { status, empty, reload, updatePick } = usePapers()
  const list =
    status.kind === 'ok'
      ? mergePicks(status.pick, status.recent).filter((p) => p.feedback !== 'skipped').slice(0, 3)
      : 'recent' in status
        ? status.recent.filter((p) => p.feedback !== 'skipped').slice(0, 3)
        : []

  return (
    <section className="today-panel papers-tile" aria-labelledby="today-papers-heading">
      <div className="section-head">
        <h2 id="today-papers-heading">Scientific articles</h2>
        <a className="muted small" href="#papers">
          All papers
        </a>
      </div>
      {empty || status.kind === 'no-interests' ? (
        <p className="empty">
          Add your research interests in <a href="#settings">Settings</a> to get scientific articles matched to your work.
        </p>
      ) : list.length > 0 ? (
        <div className="papers-list">
          {list.map((pick) => (
            <PaperCard key={pick.id} pick={pick} onChange={updatePick} compact />
          ))}
        </div>
      ) : status.kind === 'ok' ? (
        <p className="empty">
          You've skipped today's paper. A fresh one arrives tomorrow, or open <a href="#papers">Papers</a> to undo.
        </p>
      ) : status.kind === 'loading' ? (
        <p className="muted small" aria-busy="true">
          Finding scientific articles…
        </p>
      ) : status.kind === 'none-found' ? (
        <p className="empty">
          No new papers matched your interests recently. Try broader words in <a href="#settings">Settings</a>.
        </p>
      ) : (
        <p className="muted small">
          {status.kind === 'failed' && status.offline
            ? 'Offline. Scientific articles will show when you are back online.'
            : "Couldn't load scientific articles right now."}{' '}
          <button type="button" className="link" onClick={reload}>
            <RefreshCw size={12} style={{ verticalAlign: '-1px', marginRight: 3 }} aria-hidden="true" />
            Try again
          </button>
        </p>
      )}
    </section>
  )
}
