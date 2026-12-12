// Gratitude, inside Practice: the "three good things" card for today, the streak, and
// past entries read back week by week. Private: entries stay in the owner's own rows and
// are never sent to the sorter, embeddings or any outside service (see lib/gratitude.ts).
import { dailyStreak, logsFor, type GratitudeRow } from '@kuteos/core'
import { Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import {
  cleanLines,
  entryDays,
  groupByWeek,
  inputsFor,
  MAX_LINE_LENGTH,
  sameLines,
  weekLabel,
} from '../lib/gratitude.ts'
import { deleteGratitude, habitToday, saveGratitude, useAppState } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { plural } from '../lib/today.ts'

const dayName = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })

const PROMPTS = ['Something that went well', 'Someone I am glad of', 'A small pleasure']

export function GratitudeView() {
  const { gratitude, habits, habitLogs } = useAppState()
  const today = habitToday()
  const entry = gratitude.find((g) => g.local_date === today) ?? null
  const habit = habits.find((h) => h.key === 'gratitude' && !h.archived_at)
  const streak = useMemo(
    () => dailyStreak(habit ? logsFor(habit.id, habitLogs) : entryDays(gratitude), today),
    [habit, habitLogs, gratitude, today],
  )
  const weeks = useMemo(() => groupByWeek(gratitude), [gratitude])

  return (
    <>
      <Card key={entry ? `${entry.id}:${entry.updated_at}` : 'new'} entry={entry} />
      <section aria-label="Gratitude streak">
        <dl className="meditate-stats">
          <div>
            <dt>Streak</dt>
            <dd>{plural(streak.current, 'day')}</dd>
          </div>
          <div>
            <dt>Longest</dt>
            <dd>{plural(streak.longest, 'day')}</dd>
          </div>
          <div>
            <dt>Entries</dt>
            <dd>{gratitude.length}</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="gratitude-past-heading">
        <div className="section-head">
          <h2 id="gratitude-past-heading">Looking back</h2>
          <span className="muted small">Only you can see these</span>
        </div>
        {weeks.length === 0 ? (
          <p className="empty">Your good things will gather here, week by week.</p>
        ) : (
          weeks.map((week) => (
            <div key={week.start} className="gratitude-week">
              <h3 className="gratitude-week-label">{weekLabel(week.start, today)}</h3>
              <ul className="items card-items gratitude-entries">
                {week.entries.map((g) => (
                  <Past key={g.id} entry={g} />
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </>
  )
}

function Card({ entry }: { entry: GratitudeRow | null }) {
  const [inputs, setInputs] = useState(() => inputsFor(entry))
  const [saving, setSaving] = useState(false)
  const cleaned = cleanLines(inputs)
  const changed = !entry || !sameLines(entry.lines, cleaned)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!cleaned.length || saving) return
    setSaving(true)
    const ok = await saveGratitude(inputs)
    setSaving(false)
    if (ok) showToast(entry ? 'Updated.' : 'Saved. A good day to have noticed.')
  }

  return (
    <section aria-labelledby="gratitude-heading">
      <div className="section-head">
        <h1 id="gratitude-heading" className="page-title">Three good things</h1>
        <span className="muted small">{entry ? 'Today, saved' : 'Today'}</span>
      </div>
      <form className="gratitude-card" onSubmit={(e) => void submit(e)} aria-label="Three good things today">
        {inputs.map((value, i) => (
          <label key={i} className="field">
            <span>Good thing {i + 1}</span>
            <input
              type="text"
              maxLength={MAX_LINE_LENGTH}
              placeholder={PROMPTS[i]}
              value={value}
              onChange={(e) => setInputs(inputs.map((v, j) => (j === i ? e.target.value : v)))}
            />
          </label>
        ))}
        <div className="gratitude-actions">
          <button type="submit" className="primary" disabled={!cleaned.length || !changed || saving}>
            {entry ? 'Save changes' : 'Save'}
          </button>
          <span className="muted small">One is enough; three is the goal.</span>
        </div>
      </form>
    </section>
  )
}

function Past({ entry }: { entry: GratitudeRow }) {
  return (
    <li className="item">
      <div className="item-line">
        <div className="item-main">
          <span className="muted small">{dayName(entry.local_date)}</span>
          <ul className="gratitude-lines">
            {entry.lines.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          className="ghost small danger"
          aria-label={`Delete the entry of ${dayName(entry.local_date)}`}
          onClick={() => void deleteGratitude(entry.id)}
        >
          <Trash2 size={15} />
        </button>
      </div>
    </li>
  )
}
