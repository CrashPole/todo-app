// Papers: one research paper a day, picked by the `papers` Edge Function from OpenAlex and
// arXiv for the interests in Settings. Save puts it on the reading list; skip and "more like
// this" teach later picks. Everything from the sources is shown as plain text.
import { RefreshCw } from 'lucide-react'
import { PaperCard, usePapers } from '../components/Papers.tsx'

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

export function PapersView() {
  const { status, empty, reload, updatePick } = usePapers()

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
            <button type="button" className="ghost small" onClick={reload}>
              <RefreshCw size={14} />
              Try again
            </button>
          </p>
        </div>
      ) : (
        <PaperCard pick={status.pick} onChange={updatePick} />
      )}
      <p className="muted small">A new paper each day from OpenAlex and arXiv, ranked by your research interests.</p>
    </section>
  )
}
