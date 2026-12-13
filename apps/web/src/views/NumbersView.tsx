// Numbers: a bar chart per habit, per life area and for reading, over 7 days, 30 days or
// 12 months, drawn in plain SVG; a CSV export of every log; and the weekly review for this
// week or last. The sums live in lib/numbers.ts, the review in lib/review.ts.
import { Download } from 'lucide-react'
import { useId, useMemo, useState, type CSSProperties } from 'react'
import {
  areaCharts,
  csvFileName,
  formatNumber,
  habitChart,
  isRange,
  logsCsv,
  RANGES,
  totalText,
  readingCharts,
  type Chart,
  type Range,
} from '../lib/numbers.ts'
import { WeekReviewCard } from '../components/Review.tsx'
import { bests, setText, type Best } from '../lib/gym.ts'
import { useGym } from '../lib/gymSync.ts'
import { defaultReview, hasWeekActivity, weekReview, type ReviewWhich } from '../lib/review.ts'
import { getState, habitToday, ownerTimeZone, useAppState } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { activeHabits, numbersRows, plural, type NumbersRow } from '../lib/today.ts'

const RANGE_KEY = 'kuteos.numbers.range'

function savedRange(): Range {
  try {
    const v = localStorage.getItem(RANGE_KEY)
    return isRange(v) ? v : '7d'
  } catch {
    return '7d'
  }
}

export function NumbersView() {
  const { habits, habitLogs, items, categories, ready, userId } = useAppState()
  const today = habitToday()
  const zone = ownerTimeZone()
  const [range, setRange] = useState<Range>(savedRange)
  const [pickedWeek, setPickedWeek] = useState<ReviewWhich | null>(null)
  const thisWeekActive = useMemo(
    () => hasWeekActivity(items, habits, habitLogs, today, zone),
    [items, habits, habitLogs, today, zone],
  )
  const which = pickedWeek ?? defaultReview(today, thisWeekActive)
  const review = useMemo(() => weekReview(items, habits, habitLogs, today, zone, which), [items, habits, habitLogs, today, zone, which])

  const habitCharts = useMemo(
    () => activeHabits(habits).map((h) => habitChart(h, habitLogs, range, today)),
    [habits, habitLogs, range, today],
  )
  const streaks = useMemo(() => new Map(numbersRows(habits, habitLogs, today).map((r) => [r.id, r])), [habits, habitLogs, today])
  const areas = useMemo(() => areaCharts(items, categories, range, today, zone), [items, categories, range, today, zone])
  const reading = useMemo(() => readingCharts(items, range, today, zone), [items, range, today, zone])

  function pick(next: Range) {
    setRange(next)
    try {
      localStorage.setItem(RANGE_KEY, next)
    } catch {
      // Private mode: the range just isn't remembered.
    }
  }

  function exportCsv() {
    const s = getState()
    const csv = logsCsv({
      habits: s.habits,
      habitLogs: s.habitLogs,
      items: s.items,
      categories: s.categories,
      gratitude: s.gratitude,
      journal: s.journal,
      timeZone: zone,
    })
    // The BOM lets spreadsheet apps read the file as UTF-8.
    const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = csvFileName(today)
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    showToast('CSV saved: dates and numbers only, no journal or gratitude text')
  }

  return (
    <section className="numbers-view" aria-labelledby="numbers-heading">
      <div className="section-head numbers-head">
        <h1 id="numbers-heading" className="page-title">Numbers</h1>
        <div className="numbers-actions">
          <div className="segmented numbers-range" role="group" aria-label="Time range">
            {RANGES.map((r) => (
              <button key={r.id} type="button" aria-pressed={range === r.id} onClick={() => pick(r.id)}>
                {r.label}
              </button>
            ))}
          </div>
          <button type="button" className="ghost small numbers-export" onClick={exportCsv} disabled={!ready}>
            <Download size={16} aria-hidden="true" /> Export CSV
          </button>
        </div>
      </div>

      {!ready ? null : (
        <>
          <WeekReviewCard
            review={review}
            userId={userId}
            today={today}
            title="Weekly review"
            actions={
              <div className="segmented numbers-range" role="group" aria-label="Which week">
                {(
                  [
                    ['last', 'Last week'],
                    ['this', 'This week'],
                  ] as const
                ).map(([w, label]) => (
                  <button key={w} type="button" aria-pressed={which === w} onClick={() => setPickedWeek(w)}>
                    {label}
                  </button>
                ))}
              </div>
            }
          />
          <ChartGroup title="Habits" charts={habitCharts} streaks={streaks} empty="Your habits' charts show up here." />
          <ChartGroup title="Areas" charts={areas} />
          <ChartGroup title="Reading" charts={reading} />
          <LiftsGroup />
          <p className="muted small numbers-note">
            Gratitude and journal count days only; what you wrote stays private and isn't in the CSV.
          </p>
        </>
      )}
    </section>
  )
}

/** Each lift's best and where it started, the most recently trained first. */
function LiftsGroup() {
  const { sets } = useGym()
  const lifts = useMemo(() => bests(sets).slice(0, 12), [sets])
  const id = useId()
  if (lifts.length === 0) return null
  return (
    <section className="numbers-group" aria-labelledby={id}>
      <h3 id={id} className="numbers-group-title">
        Lifts
      </h3>
      <div className="numbers-grid">
        {lifts.map((b) => (
          <LiftCard key={b.exercise} best={b} />
        ))}
      </div>
    </section>
  )
}

const dayText = (date: string) =>
  new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))

function LiftCard({ best }: { best: Best }) {
  const pts = best.history.slice(-30)
  const vals = pts.map((h) => h.weight ?? h.reps)
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const line = pts
    .map((_, i) => {
      const x = pts.length === 1 ? 50 : (i / (pts.length - 1)) * 100
      const y = hi === lo ? 14 : 26 - ((vals[i] - lo) / (hi - lo)) * 24
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  const grew = best.history.length > 1 && (best.weight ?? best.reps) > (best.firstWeight ?? best.firstReps)
  return (
    <article className="numbers-card gym-lift">
      <div className="numbers-card-head">
        <h4>{best.exercise}</h4>
        <span className="numbers-total">{setText(best)}</span>
      </div>
      <svg className="gym-lift-line" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={line} />
      </svg>
      <p className="numbers-summary muted small">
        Best on {dayText(best.date)}
        {grew ? ` · from ${setText({ weight: best.firstWeight, reps: best.firstReps })} on ${dayText(best.firstDate)}` : ''}
      </p>
    </article>
  )
}

function ChartGroup({
  title,
  charts,
  streaks,
  empty,
}: {
  title: string
  charts: Chart[]
  streaks?: Map<string, NumbersRow>
  empty?: string
}) {
  const id = useId()
  if (charts.length === 0) return empty ? <p className="empty">{empty}</p> : null
  return (
    <section className="numbers-group" aria-labelledby={id}>
      <h3 id={id} className="numbers-group-title">
        {title}
      </h3>
      <div className="numbers-grid">
        {charts.map((c) => (
          <ChartCard key={c.id} chart={c} streak={streaks?.get(c.id.replace(/^habit:/, ''))} />
        ))}
      </div>
    </section>
  )
}

const W = 320
const H = 130
const TOP = 16
const BOTTOM = 18

function ChartCard({ chart, streak }: { chart: Chart; streak?: NumbersRow }) {
  const id = useId()
  const n = chart.values.length
  const max = Math.max(0, ...chart.values)
  const slot = W / n
  const gap = n > 12 ? 2 : 6
  const barW = Math.max(2, slot - gap)
  const plot = H - TOP - BOTTOM
  const every = n > 12 ? 5 : 1
  const style = chart.colour ? ({ '--bar': chart.colour } as CSSProperties) : undefined

  return (
    <article className="numbers-card" style={style}>
      <div className="numbers-card-head">
        <h4 id={`${id}-t`}>{chart.title}</h4>
        <span className="numbers-total">{totalText(chart)}</span>
      </div>
      <svg className="numbers-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-t ${id}-d`}>
        <desc id={`${id}-d`}>{chart.summary}</desc>
        <line className="numbers-base" x1={0} x2={W} y1={H - BOTTOM + 0.5} y2={H - BOTTOM + 0.5} />
        {max > 0 && (
          <>
            <line className="numbers-gridline" x1={0} x2={W} y1={TOP + 0.5} y2={TOP + 0.5} />
            <text className="numbers-max" x={W} y={TOP - 4} textAnchor="end">
              {formatNumber(max)}
            </text>
          </>
        )}
        {chart.values.map((v, i) => {
          const h = max > 0 ? Math.max(v > 0 ? 2 : 0, (v / max) * plot) : 0
          const x = i * slot + (slot - barW) / 2
          const last = i === n - 1
          const b = chart.buckets[i]!
          return (
            <g key={b.from}>
              <rect
                className={last ? 'numbers-bar now' : 'numbers-bar'}
                x={x}
                y={H - BOTTOM - h}
                width={barW}
                height={h}
                rx={Math.min(4, barW / 2)}
              >
                <title>{`${b.long}: ${formatNumber(v)} ${v === 1 ? chart.unitOne : chart.unit}`}</title>
              </rect>
              {(i % every === 0 || last) && (
                <text className="numbers-label" x={i * slot + slot / 2} y={H - 4} textAnchor="middle">
                  {b.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <p className="numbers-summary muted small">{chart.summary}</p>
      {streak && (
        <p className="numbers-streak small">
          Streak {plural(streak.current, streak.unit)} · longest {plural(streak.longest, streak.unit)} · this month{' '}
          {streak.month}
        </p>
      )}
    </article>
  )
}
