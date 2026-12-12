// Today, the home briefing: greeting with routine progress, capture + inline review tray,
// reminders, weather & quote, next tasks & habits, reading & news, and the week's numbers
// (on Sundays, the weekly review in its place). In the evening reminders and the day's
// numbers come first. Calm on purpose: no red, no shouting counters.
import { dayProgress, reminders, routinePartAt } from '@kuteos/core'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { DumpBox } from '../components/DumpBox.tsx'
import { HabitList } from '../components/Habits.tsx'
import { ItemRowView } from '../components/Item.tsx'
import { ArticleOfTheDay, EncouragementLine, WeekNumbersCard } from '../components/Morning.tsx'
import { NewsTile } from '../components/News.tsx'
import { WeekReviewCard } from '../components/Review.tsx'
import { DayNumbersCard, ReminderStrip, RoutinePill } from '../components/Routine.tsx'
import { PendingCaptures, Tray } from '../components/Tray.tsx'
import { WeatherTile } from '../components/Weather.tsx'
import { localDate } from '../lib/logic.ts'
import { articleOfTheDay, encouragement, weekNumbers } from '../lib/morning.ts'
import { deviceTimeZone } from '../lib/profile.ts'
import { dismissReview, isReviewDismissed, isSunday, reviewWeek, weekReview } from '../lib/review.ts'
import { quoteCredit, quoteOfTheDay, quoteText } from '../lib/quotes.ts'
import { habitToday, useAppState } from '../lib/store.ts'
import { activeHabits, dayNumbers, greeting, nextThings } from '../lib/today.ts'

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
  const { items, habits, habitLogs, profile, ready, userId } = useAppState()
  const now = useMinute()
  const zone = profile?.time_zone ?? deviceTimeZone()
  const hello = greeting(now, zone)
  const today = habitToday()
  const part = routinePartAt(now, zone, profile?.morning_time, profile?.evening_time)
  const quote = useMemo(() => quoteOfTheDay(items, today, zone), [items, today, zone])
  const credit = quote ? quoteCredit(quote) : null
  const itemDay = localDate(now)
  const next = useMemo(() => nextThings(items, itemDay), [items, itemDay])
  const list = useMemo(() => activeHabits(habits), [habits])
  const progress = useMemo(() => dayProgress(habits, habitLogs, part, today), [habits, habitLogs, part, today])
  const open = useMemo(() => reminders(habits, habitLogs, part, today), [habits, habitLogs, part, today])
  const numbers = useMemo(() => dayNumbers(items, habits, habitLogs, today, zone), [items, habits, habitLogs, today, zone])
  const article = useMemo(() => articleOfTheDay(items, today, zone), [items, today, zone])
  const week = useMemo(() => weekNumbers(items, habits, habitLogs, today, zone), [items, habits, habitLogs, today, zone])
  const cheer = useMemo(
    () => encouragement({ items, habits, logs: habitLogs, today, timeZone: zone, progress }, quote?.id ?? null),
    [items, habits, habitLogs, today, zone, progress, quote],
  )
  const evening = part === 'evening'

  // Sundays: "Your week" takes the place of "This week in numbers", until put away for the week.
  const sunday = isSunday(today)
  const monday = reviewWeek(today, 'this').from
  const [dismissedWeek, setDismissedWeek] = useState<string | null>(null)
  const reviewShown =
    sunday && dismissedWeek !== monday && !(userId && isReviewDismissed(localStorage, userId, monday))
  const review = useMemo(
    () => (reviewShown ? weekReview(items, habits, habitLogs, today, zone, 'this') : null),
    [reviewShown, items, habits, habitLogs, today, zone],
  )

  const capture: ReactNode = (
    <div className="today-capture">
      <DumpBox />
      <PendingCaptures />
      <Tray />
    </div>
  )
  const strip: ReactNode = <ReminderStrip habits={open} part={part} />

  return (
    <div className="today-view">
      <section className="today-greeting" aria-labelledby="today-heading">
        <div className="today-greeting-main">
          <h1 id="today-heading" className="page-title">
            {hello.hello}
          </h1>
          <p className="muted today-date">{hello.date}</p>
        </div>
        {ready && <RoutinePill progress={progress} />}
      </section>

      {evening ? (
        <>
          {strip}
          {ready && <DayNumbersCard numbers={numbers} />}
          {capture}
        </>
      ) : (
        <>
          {capture}
          {strip}
        </>
      )}

      <div className="today-grid">
        <WeatherTile />
        {quote && (
          <section className="today-quote-wrap" aria-label="Quote of the day">
            <a className="today-quote" href="#quotes">
              <span className="read-kind">Quote of the day</span>
              <blockquote className="quote-text">{quoteText(quote)}</blockquote>
              {credit && <span className="muted small">{credit}</span>}
            </a>
          </section>
        )}
      </div>

      <div className="today-grid">
        <section className="today-panel" aria-labelledby="today-next-heading">
          <div className="section-head">
            <h2 id="today-next-heading">Next</h2>
            <a className="muted small" href="#now">
              All to-dos
            </a>
          </div>
          {next.length > 0 ? (
            <ul className="items card-items">
              {next.map((item) => (
                <ItemRowView key={item.id} item={item} />
              ))}
            </ul>
          ) : (
            ready && <p className="empty">Nothing pressing. Dump whatever is on your mind above.</p>
          )}
        </section>

        {list.length > 0 && (
          <section className="today-panel" aria-labelledby="today-habits-heading">
            <div className="section-head">
              <h2 id="today-habits-heading">Habits today</h2>
              <a className="muted small" href="#practice">
                Practice
              </a>
            </div>
            <div className="surface-card habit-card">
              <HabitList habits={list} logs={habitLogs} today={today} />
            </div>
          </section>
        )}
      </div>

      {ready && cheer && <EncouragementLine line={cheer} hideQuote={Boolean(quote)} />}

      <div className="today-grid">
        {article && <ArticleOfTheDay item={article} />}
        <NewsTile />
      </div>

      {ready &&
        (review ? (
          <WeekReviewCard
            review={review}
            userId={userId}
            today={today}
            onDismiss={() => {
              if (userId) dismissReview(localStorage, userId, monday)
              setDismissedWeek(monday)
            }}
          />
        ) : (
          <WeekNumbersCard week={week} />
        ))}
    </div>
  )
}
