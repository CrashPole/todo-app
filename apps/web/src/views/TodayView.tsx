// Today, the calm editorial home screen:
// 1. Greeting + compact weather & next-hour rain chip (tap for the full rain graph)
// 2. A slick quote line from your own Quotes
// 3. Urgent to-dos
// 4. Newsfeed with thumbnails
// 5. Scientific articles to read
// Capture starts from the floating "+" button; numbers live in Numbers; practices live in Practice.
import { ArrowRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { GymTile } from '../components/GymTile.tsx'
import { WeekendTile } from '../components/WeekendTile.tsx'
import { ItemRowView } from '../components/Item.tsx'
import { NewsTile } from '../components/News.tsx'
import { PapersTile } from '../components/Papers.tsx'
import { WeatherChip } from '../components/Weather.tsx'
import { localDate, todoSections } from '../lib/logic.ts'
import { deviceTimeZone } from '../lib/profile.ts'
import { quoteCredit, quoteOfTheDay, quoteText, unquote } from '../lib/quotes.ts'
import { habitToday, useAppState } from '../lib/store.ts'
import { greeting } from '../lib/today.ts'

/** The current time, updated every minute so the greeting turns with the day. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

export function TodayView() {
  const { items, categories, profile, ready } = useAppState()
  const now = useMinute()
  const zone = profile?.time_zone ?? deviceTimeZone()
  const hello = greeting(now, zone)
  const today = habitToday()
  const itemDay = localDate(now)
  const quote = useMemo(() => quoteOfTheDay(items, today, zone), [items, today, zone])
  const credit = quote ? quoteCredit(quote) : null
  const urgent = useMemo(() => todoSections(items, categories, itemDay).urgent, [items, categories, itemDay])
  const unreviewed = useMemo(() => items.filter((i) => !i.reviewed && i.kind === 'task').length, [items])
  const evening = hello.part === 'evening'

  return (
    <div className={`today-view today-${hello.part}`}>
      <section className="today-greeting" aria-labelledby="today-heading">
        <div className="today-greeting-main">
          <h1 id="today-heading" className="page-title">
            {hello.hello}
          </h1>
          <p className="muted today-date">{hello.date}</p>
        </div>
        <WeatherChip evening={evening} zone={zone} />
      </section>

      {quote && (
        <a className="today-quote-line" href="#quotes" aria-label="Quote of the day">
          <span className="today-quote-body">“{unquote(quoteText(quote))}”</span>
          {credit && <span className="today-quote-credit"> — {credit}</span>}
        </a>
      )}

      <section className="today-panel todo-urgent" aria-labelledby="today-urgent-heading">
        <div className="section-head">
          <h2 id="today-urgent-heading">
            Urgent to-dos
            {urgent.length > 0 && <span className="count">{urgent.length}</span>}
          </h2>
          <div className="today-head-links">
            {unreviewed > 0 && (
              <a className="today-review-pill" href="#now">
                {unreviewed} new to check
                <ArrowRight size={13} aria-hidden="true" />
              </a>
            )}
            <a className="muted small" href="#now">
              All of To do
            </a>
          </div>
        </div>
        {urgent.length > 0 ? (
          <ul className="items card-items">
            {urgent.map((item) => (
              <ItemRowView key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          ready && <p className="empty">No urgent to-dos right now.</p>
        )}
      </section>

      <GymTile />

      <WeekendTile />

      <NewsTile />

      <PapersTile />
    </div>
  )
}
