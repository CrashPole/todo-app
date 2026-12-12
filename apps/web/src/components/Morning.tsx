// Today's morning picks (E1): the article of the day from the reading list, the
// encouragement line, and "This week in numbers". What they show: lib/morning.ts.
import type { ItemRow } from '@kuteos/core'
import { Check, Sparkles } from 'lucide-react'
import { itemUrl, linkHost, statusPatch } from '../lib/logic.ts'
import { weekCells, type Encouragement, type WeekNumbers } from '../lib/morning.ts'
import { updateItem } from '../lib/store.ts'

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** "Read today": one unread article from the reading list, with Mark read. */
export function ArticleOfTheDay({ item }: { item: ItemRow }) {
  const url = itemUrl(item)
  const site = text(item.data?.site) ?? (url ? linkHost(url) : null)
  const source = [site, text(item.data?.author)].filter(Boolean).join(' · ')
  return (
    <section aria-labelledby="today-read-heading">
      <div className="section-head">
        <h2 id="today-read-heading">Read today</h2>
        <a className="muted small" href="#reading">
          All reading
        </a>
      </div>
      <div className="read-block">
        <span className="read-kind">From your reading list</span>
        {url ? (
          <a className="read-title" href={url} target="_blank" rel="noreferrer noopener">
            {item.title}
          </a>
        ) : (
          <span className="read-title">{item.title}</span>
        )}
        {source && <span className="muted small">{source}</span>}
        <div className="read-actions">
          <button type="button" className="ghost small" onClick={() => void updateItem(item.id, statusPatch(item, 'read'))}>
            <Check size={14} />
            Mark read
          </button>
        </div>
      </div>
    </section>
  )
}

/** One line from the owner's own numbers, and optionally one of their own short quotes. */
export function EncouragementLine({ line, hideQuote = false }: { line: Encouragement; hideQuote?: boolean }) {
  return (
    <section className="encourage" aria-label="Encouragement">
      <Sparkles size={18} aria-hidden="true" className="encourage-icon" />
      <div className="encourage-text">
        <p>{line.text}</p>
        {!hideQuote && line.quote && (
          <p className="encourage-quote">
            <q>{line.quote.text}</q>
            {line.quote.credit && <span className="muted small"> {line.quote.credit}</span>}
          </p>
        )}
      </div>
    </section>
  )
}

/** Monday to today: tasks done, minutes meditated, km run, articles read. */
export function WeekNumbersCard({ week }: { week: WeekNumbers }) {
  const cells = weekCells(week)
  return (
    <section aria-labelledby="today-week-heading">
      <div className="section-head">
        <h2 id="today-week-heading">This week in numbers</h2>
        <a className="muted small" href="#numbers">
          All charts
        </a>
      </div>
      <dl className="day-numbers">
        {cells.map((c) => (
          <div key={c.label}>
            <dt className="muted small">{c.label}</dt>
            <dd>{c.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
