// Today's Gym card: today's session and how far through it is; nothing until a routine is set.

import { isRest, nextSession, progress, sessionText, WEEKDAYS, weekdayIndex } from '../lib/gym.ts'
import { sessionWeekday, useGym } from '../lib/gymSync.ts'
import { habitToday } from '../lib/store.ts'

export function GymTile() {
  const gym = useGym()
  if (!gym.routine) return null
  const today = habitToday()
  const own = weekdayIndex(today)
  const day = gym.routine[sessionWeekday(gym, today, own)]
  const rest = isRest(day)
  const next = rest ? nextSession(gym.routine, today) : null
  const done = rest ? null : progress(day, gym.sets, today)
  return (
    <section className="today-panel gym-tile" aria-labelledby="today-gym-heading">
      <div className="section-head">
        <h2 id="today-gym-heading">Gym</h2>
        <a className="muted small" href="#gym">
          {rest ? 'Routine' : done && done.sets > 0 ? 'Carry on' : 'Start workout'}
        </a>
      </div>
      <p className="gym-tile-line">
        <a href="#gym">Today: {sessionText(day)}</a>
        {done && done.sets > 0 && (
          <span className="muted small">
            {' '}
            · {done.done} of {done.total} done
          </span>
        )}
        {next && (
          <span className="muted small">
            {' '}
            · next {WEEKDAYS[next.weekday]}, {next.day.name}
          </span>
        )}
      </p>
    </section>
  )
}
