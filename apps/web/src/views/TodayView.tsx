// Today, the new home: greeting with the routine so far, capture, the reminder strip, the rain for the next two
// hours, the quote of the day, streaks, the encouragement line, the next three things and today's habits, the
// article of the day, and this week in numbers (on Sundays, the weekly review in its place). In the evening the reminders and the day's numbers come first.
// Each block links through to its tab. Calm on purpose: no red, no counters shouting.
import { dayProgress, reminders, routinePartAt } from '@kuteos/core'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { DumpBox } from '../components/DumpBox.tsx'
import { HabitList } from '../components/Habits.tsx'
import { ItemRowView } from '../components/Item.tsx'
import { ArticleOfTheDay, EncouragementLine, WeekNumbersCard } from '../components/Morning.tsx'
import { NewsTile } from '../components/News.tsx'
import { WeekReviewCard } from '../components/Review.tsx'
import { DayNumbersCard, ReminderStrip, RoutinePill } from '../components/Routine.tsx'
import { PendingCaptures } from '../components/Tray.tsx'
import { WeatherTile } from '../components/Weather.tsx'
import { localDate } from '../lib/logic.ts'
import { articleOfTheDay, encouragement, weekNumbers } from '../lib/morning.ts'
import { deviceTimeZone } from '../lib/profile.ts'
import { dismissReview, isReviewDismissed, isSunday, reviewWeek, weekReview } from '../lib/review.ts'
import { quoteCredit, quoteOfTheDay, quoteText } from '../lib/quotes.ts'
import { practiceHref, TAB_HREF } from '../lib/routes.ts'
import { habitToday, useAppState } from '../lib/store.ts'
import { activeHabits, dayNumbers, greeting, nextThings, streakChips, streakText } from '../lib/today.ts'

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
  const chips = useMemo(() => streakChips(habits, habitLogs, today), [habits, habitLogs, today])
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
    <>
      <DumpBox />
      <PendingCaptures />
    </>
  )
  const strip: ReactNode = <ReminderStrip habits={open} part={part} />

  return (
    <>
      <section className="today-greeting" aria-labelledby="today-heading">
        <h2 id="today-heading">{hello.hello}</h2>
        <p className="muted">{hello.date}</p>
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

      <WeatherTile />

      {quote && (
        <section aria-label="Quote of the day">
          <a className="today-quote" href="#quotes">
            <blockquote className="quote-text">{quoteText(quote)}</blockquote>
            {credit && <span className="muted small">{credit}</span>}
          </a>
        </section>
      )}

      {chips.length > 0 && (
        <section aria-label="Streaks">
          <ul className="chips today-streaks">
            {chips.map((c) => (
              <li key={c.key}>
                <a className="chip today-streak" href={c.key === 'meditate' || c.key === 'gratitude' || c.key === 'journal' ? practiceHref(c.key) : TAB_HREF.practice}>
                  <span>{c.name}</span>
                  <span className="muted">{streakText(c.streak, c.unit)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ready && cheer && <EncouragementLine line={cheer} />}

      <section aria-labelledby="today-next-heading">
        <div className="section-head">
          <h2 id="today-next-heading">Next</h2>
          <a className="muted small" href="#now">
            All of Now
          </a>
        </div>
        {next.length > 0 ? (
          <ul className="items">
            {next.map((item) => (
              <ItemRowView key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          ready && <p className="empty">Nothing pressing. Dump whatever is on your mind above.</p>
        )}
      </section>

      {list.length > 0 && (
        <section aria-labelledby="today-habits-heading">
          <div className="section-head">
            <h2 id="today-habits-heading">Habits today</h2>
            <a className="muted small" href="#practice">
              Practice
            </a>
          </div>
          <HabitList habits={list} logs={habitLogs} today={today} />
        </section>
      )}

      {article && <ArticleOfTheDay item={article} />}

      <NewsTile />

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
    </>
  )
}
