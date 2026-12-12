// Numbers: a first table of each habit's streaks and this month. Charts and CSV come in K1.
import { useMemo } from 'react'
import { habitToday, useAppState } from '../lib/store.ts'
import { numbersRows } from '../lib/today.ts'

export function NumbersView() {
  const { habits, habitLogs, ready } = useAppState()
  const today = habitToday()
  const rows = useMemo(() => numbersRows(habits, habitLogs, today), [habits, habitLogs, today])

  return (
    <section aria-labelledby="numbers-heading">
      <div className="section-head">
        <h2 id="numbers-heading">Numbers</h2>
      </div>
      {rows.length > 0 ? (
        <div className="numbers-wrap">
          <table className="numbers-table">
            <caption className="muted small">Streaks are in days, or in weeks for weekly habits.</caption>
            <thead>
              <tr>
                <th scope="col">Habit</th>
                <th scope="col">Current</th>
                <th scope="col">Longest</th>
                <th scope="col">This month</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row">{r.name}</th>
                  <td>
                    {r.current} {r.unit === 'week' ? 'wk' : 'd'}
                  </td>
                  <td>
                    {r.longest} {r.unit === 'week' ? 'wk' : 'd'}
                  </td>
                  <td>{r.month}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        ready && <p className="empty">Your habits' numbers show up here.</p>
      )}
    </section>
  )
}
