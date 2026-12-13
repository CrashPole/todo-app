// The jobs board: one column per application stage. On a phone the columns scroll sideways.
// Above it, the roles the daily job search sent (see JobLeads).
import { getKind, type ItemRow } from '@kuteos/core'
import { ArrowRight, ExternalLink, Pencil } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ChipSelect, ItemEditor } from '../components/Item.tsx'
import { JobLeads } from '../components/JobLeads.tsx'
import { Tray } from '../components/Tray.tsx'
import { dueLabel, itemUrl, jobColumns, jobStage, linkHost, localDate, nextJobStage, statusPatch } from '../lib/logic.ts'
import { updateItem, useAppState } from '../lib/store.ts'

const STAGES = getKind('job')?.statuses ?? []
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function JobCard({ item }: { item: ItemRow }) {
  const [editing, setEditing] = useState(false)
  const url = itemUrl(item)
  const stage = jobStage(item)
  const next = nextJobStage(stage)
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const company = text(item.data?.company)
  const details = [text(item.data?.location), text(item.data?.salary)].filter(Boolean).join(' · ')
  const due = item.due_on && stage !== 'closed' ? dueLabel(item.due_on, localDate()) : null
  const move = (to: string) => void updateItem(item.id, statusPatch(item, to))
  return (
    <li className={stage === 'closed' ? 'job closed' : 'job'}>
      <p className="job-title">{item.title}</p>
      {company && <p className="job-company">{company}</p>}
      {details && <p className="muted small">{details}</p>}
      {due && (
        <p className="small">
          <span className={`due-${due.tone}`}>{due.tone === 'past' ? `Deadline was ${due.text.replace(/^from /, '')}` : `Deadline: ${due.text}`}</span>
        </p>
      )}
      {url && (
        <p className="tray-link">
          <a href={url} target="_blank" rel="noreferrer noopener">
            <ExternalLink size={12} aria-hidden="true" />
            <span>{linkHost(url)}</span>
          </a>
        </p>
      )}
      <div className="job-actions">
        <ChipSelect label={`Stage of "${item.title}"`} value={stage} onChange={move} display={capitalise(stage)}>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {capitalise(s)}
            </option>
          ))}
        </ChipSelect>
        {next && (
          <button
            type="button"
            className="icon-button"
            aria-label={`Move "${item.title}" to ${next}`}
            title={`Move to ${next}`}
            onClick={() => move(next)}
          >
            <ArrowRight size={16} />
          </button>
        )}
        <button
          type="button"
          className="icon-button push"
          aria-label={`Edit "${item.title}"`}
          aria-expanded={editing}
          onClick={() => setEditing((v) => !v)}
        >
          <Pencil size={15} />
        </button>
      </div>
      {editing && <ItemEditor item={item} onClose={() => setEditing(false)} />}
    </li>
  )
}

export function JobsView() {
  const { items, ready } = useAppState()
  const jobs = useMemo(() => items.filter((i) => i.kind === 'job'), [items])
  const columns = useMemo(() => jobColumns(jobs), [jobs])
  return (
    <section className="jobs-view" aria-labelledby="jobs-heading">
      <div className="section-head">
        <h1 id="jobs-heading" className="page-title">Jobs</h1>
      </div>
      <Tray kinds={['job']} />
      <JobLeads />
      {jobs.length === 0 ? (
        ready && <p className="empty">No jobs yet. Paste a link to a posting into the dump box and Kuteos will file it here.</p>
      ) : (
        <div className="board" tabIndex={0} role="group" aria-label="Jobs by stage">
          {columns.map((c) => (
            <div key={c.id} className="column">
              <h3>
                {c.label}
                <span className="count">{c.items.length}</span>
              </h3>
              <ul>
                {c.items.map((item) => (
                  <JobCard key={item.id} item={item} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
