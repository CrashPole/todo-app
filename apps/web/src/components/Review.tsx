// "Your week": the weekly review card (K2). On Sundays it takes the place of "This week in
// numbers" on Today; Numbers shows it for this week or last. What it shows: lib/review.ts.
// The journal prompt opens the Journal page with that prompt; nothing is sent anywhere.
import type { DateOnly } from '@kuteos/core'
import { PenLine, X } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { handPrompt } from '../lib/journal.ts'
import type { WeekReview } from '../lib/review.ts'
import { plural } from '../lib/today.ts'

export function WeekReviewCard({
  review,
  userId,
  today,
  title = 'Your week',
  actions,
  onDismiss,
}: {
  review: WeekReview
  userId: string | null
  today: DateOnly
  title?: string
  /** Extra controls beside the heading (Numbers' "This week" / "Last week"). */
  actions?: ReactNode
  onDismiss?: () => void
}) {
  const id = useId()
  const most = Math.max(1, ...review.days.map((d) => d.done.length))
  return (
    <section className="review" aria-labelledby={`${id}-h`}>
      <div className="section-head review-head">
        <div>
          <h2 id={`${id}-h`}>{title}</h2>
          <p className="muted small review-range">{review.range}</p>
        </div>
        <div className="review-actions">
          {actions}
          {onDismiss && (
            <button type="button" className="ghost small" onClick={onDismiss} aria-label="Put the weekly review away until next week">
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <dl className="day-numbers">
        {review.cells.map((c) => (
          <div key={c.label}>
            <dt className="muted small">{c.label}</dt>
            <dd>{c.value}</dd>
          </div>
        ))}
      </dl>

      <div className="review-block">
        <h3 className="review-label">Practices</h3>
        <ol className="review-strip" aria-label={`Practices done each day: ${plural(review.practiceTotal, 'practice')} this week`}>
          {review.days.map((d) => {
            const n = d.done.length
            const what = d.ahead ? 'still to come' : n ? `${plural(n, 'practice')}: ${d.done.join(', ')}` : 'none'
            return (
              <li key={d.date} className={d.ahead ? 'review-day ahead' : 'review-day'} title={`${d.label}: ${what}`}>
                <span className="review-bar" aria-hidden="true">
                  <span style={{ height: `${(n / most) * 100}%` }} />
                </span>
                <span className="review-count">{d.ahead ? '' : n}</span>
                <span className="muted small">{d.label}</span>
                <span className="sr-only">{what}</span>
              </li>
            )
          })}
        </ol>
      </div>

      {review.streaks.length > 0 && (
        <div className="review-block">
          <h3 className="review-label">Best streaks</h3>
          <ul className="chips review-streaks">
            {review.streaks.map((s) => (
              <li key={s.id} className="chip">
                <span>{s.name}</span>
                <span className="muted">{s.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="review-prompt">
        <p>{review.prompt}</p>
        <a
          className="ghost small"
          href="#journal"
          onClick={() => {
            if (userId) handPrompt(localStorage, userId, review.prompt, 'diary', today)
          }}
        >
          <PenLine size={15} aria-hidden="true" />
          Write about it
        </a>
      </div>
    </section>
  )
}
