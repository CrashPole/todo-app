import assert from 'node:assert/strict'
import {
  dueDate,
  dueRoutines,
  localClock,
  minutesOf,
  openPractices,
  type ProfileRow,
  type ReminderHabit,
  type ReminderLog,
  type ReminderPayload,
  type ReminderStore,
  reminderPayload,
  runReminders,
  sameSecret,
  slotOf,
  SLOT_MS,
  type SubscriptionRow,
  weekStartOf,
} from '../reminders.ts'

const at = (iso: string) => Date.parse(iso)
const due = (time: string, iso: string, zone: string) => dueDate(minutesOf(time)!, slotOf(at(iso)), zone)

/** Every run of a day (UTC quarter hours) at which `time` is due in `zone`. */
function runsFor(time: string, zone: string, fromIso: string, hours = 48) {
  const out: { run: string; date: string }[] = []
  for (let t = at(fromIso); t < at(fromIso) + hours * 3600_000; t += SLOT_MS) {
    const date = dueDate(minutesOf(time)!, t, zone)
    if (date) out.push({ run: new Date(t).toISOString(), date })
  }
  return out
}

Deno.test('a run is the nearest quarter hour, a little early or late', () => {
  assert.equal(slotOf(at('2026-12-12T06:00:00Z')), at('2026-12-12T06:00:00Z'))
  assert.equal(slotOf(at('2026-12-12T05:59:40Z')), at('2026-12-12T06:00:00Z'))
  assert.equal(slotOf(at('2026-12-12T06:07:20Z')), at('2026-12-12T06:00:00Z'))
  assert.equal(slotOf(at('2026-12-12T06:07:40Z')), at('2026-12-12T06:15:00Z'))
})

Deno.test('times are due in the window after the last run, up to and including this one', () => {
  // Amsterdam in winter is UTC+1: 07:00 there is 06:00 UTC.
  assert.equal(due('07:00', '2026-12-12T06:00:10Z', 'Europe/Amsterdam'), '2026-12-12')
  assert.equal(due('07:00', '2026-12-12T05:45:00Z', 'Europe/Amsterdam'), null)
  assert.equal(due('07:00', '2026-12-12T06:15:00Z', 'Europe/Amsterdam'), null)
  // Off the quarter: 07:05 goes with the 07:15 run, never early.
  assert.equal(due('07:05', '2026-12-12T06:00:00Z', 'Europe/Amsterdam'), null)
  assert.equal(due('07:05', '2026-12-12T06:15:00Z', 'Europe/Amsterdam'), '2026-12-12')
  // Exactly once a day.
  assert.deepEqual(runsFor('07:00', 'Europe/Amsterdam', '2026-12-12T00:00:00Z', 24), [{ run: '2026-12-12T06:00:00.000Z', date: '2026-12-12' }])
})

Deno.test('time zones: east, west and quarter-hour offsets', () => {
  assert.equal(due('07:00', '2026-12-12T01:15:00Z', 'Asia/Kathmandu'), '2026-12-12') // UTC+5:45
  assert.equal(due('07:00', '2026-12-12T01:30:00Z', 'Asia/Kathmandu'), null)
  assert.equal(due('07:00', '2026-07-01T11:00:00Z', 'America/New_York'), '2026-07-01') // EDT, UTC-4
  assert.equal(due('07:00', '2026-12-12T12:00:00Z', 'America/New_York'), '2026-12-12') // EST, UTC-5
  assert.equal(due('21:00', '2026-12-12T08:00:00Z', 'Pacific/Auckland'), '2026-12-12') // NZDT, UTC+13
  assert.equal(due('07:00', '2026-12-11T20:30:00Z', 'Australia/Adelaide'), '2026-12-12') // ACDT, UTC+10:30
})

Deno.test('an unknown zone is UTC', () => {
  assert.equal(due('07:00', '2026-12-12T07:00:00Z', 'Mars/Olympus'), '2026-12-12')
  assert.deepEqual(localClock(at('2026-12-12T07:00:00Z'), ''), { date: '2026-12-12', minutes: 420 })
})

Deno.test('around midnight the date is the one the time belongs to', () => {
  assert.equal(due('00:00', '2026-12-12T00:00:00Z', 'UTC'), '2026-12-12')
  assert.equal(due('23:50', '2026-12-12T00:00:00Z', 'UTC'), '2026-12-11')
  assert.equal(due('23:45', '2026-12-12T00:00:00Z', 'UTC'), null)
  assert.equal(due('23:45', '2026-12-11T23:45:00Z', 'UTC'), '2026-12-11')
  assert.equal(due('00:10', '2026-12-12T00:15:00Z', 'UTC'), '2026-12-12')
})

Deno.test('clocks going forward: a time that is skipped is still sent, once', () => {
  // Amsterdam, 29 March 2026: 02:00 CET becomes 03:00 CEST at 01:00 UTC.
  assert.deepEqual(runsFor('02:30', 'Europe/Amsterdam', '2026-03-28T12:00:00Z', 24), [{ run: '2026-03-29T01:00:00.000Z', date: '2026-03-29' }])
  assert.deepEqual(runsFor('03:00', 'Europe/Amsterdam', '2026-03-28T12:00:00Z', 24), [{ run: '2026-03-29T01:00:00.000Z', date: '2026-03-29' }])
  // The morning after, 07:00 is 05:00 UTC.
  assert.deepEqual(runsFor('07:00', 'Europe/Amsterdam', '2026-03-29T00:00:00Z', 24), [{ run: '2026-03-29T05:00:00.000Z', date: '2026-03-29' }])
  // New York, 8 March 2026: 02:00 EST becomes 03:00 EDT at 07:00 UTC.
  assert.deepEqual(runsFor('02:30', 'America/New_York', '2026-03-08T00:00:00Z', 24), [{ run: '2026-03-08T07:00:00.000Z', date: '2026-03-08' }])
})

Deno.test('clocks going back: a repeated time comes round twice with the same date', () => {
  // Amsterdam, 25 October 2026: 03:00 CEST becomes 02:00 CET at 01:00 UTC.
  assert.deepEqual(runsFor('02:30', 'Europe/Amsterdam', '2026-10-24T12:00:00Z', 24), [
    { run: '2026-10-25T00:30:00.000Z', date: '2026-10-25' },
    { run: '2026-10-25T01:30:00.000Z', date: '2026-10-25' },
  ])
  // The window across the change itself is empty.
  assert.equal(due('02:00', '2026-10-25T01:00:00Z', 'Europe/Amsterdam'), null)
  assert.equal(due('02:50', '2026-10-25T01:00:00Z', 'Europe/Amsterdam'), null)
  // Times outside the repeated hour stay single.
  assert.deepEqual(runsFor('07:00', 'Europe/Amsterdam', '2026-10-24T12:00:00Z', 24), [{ run: '2026-10-25T06:00:00.000Z', date: '2026-10-25' }])
  assert.deepEqual(runsFor('21:00', 'America/New_York', '2026-10-31T12:00:00Z', 48).map((r) => r.date), ['2026-10-31', '2026-11-01'])
})

Deno.test('every quarter-hour time is due exactly once on an ordinary day, in many zones', () => {
  for (const zone of ['UTC', 'Europe/Amsterdam', 'America/Los_Angeles', 'Asia/Kolkata', 'Asia/Kathmandu', 'Pacific/Chatham']) {
    for (let m = 0; m < 1440; m += 15) {
      const time = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
      const runs = runsFor(time, zone, '2026-12-11T00:00:00Z', 72).filter((r) => r.date === '2026-12-12')
      assert.equal(runs.length, 1, `${zone} ${time}`)
    }
  }
})

Deno.test('dueRoutines: morning and evening, with defaults for missing times', () => {
  const p = { time_zone: 'Europe/Amsterdam', morning_time: '06:30:00', evening_time: '21:00:00' }
  assert.deepEqual(dueRoutines(p, at('2026-12-12T05:30:00Z')), [{ routine: 'morning', date: '2026-12-12', key: '2026-12-12/morning' }])
  assert.deepEqual(dueRoutines(p, at('2026-12-12T20:00:00Z')), [{ routine: 'evening', date: '2026-12-12', key: '2026-12-12/evening' }])
  assert.deepEqual(dueRoutines(p, at('2026-12-12T12:00:00Z')), [])
  const none = { time_zone: null, morning_time: null, evening_time: 'nonsense' }
  assert.deepEqual(dueRoutines(none, at('2026-12-12T07:00:00Z')).map((d) => d.routine), ['morning'])
  assert.deepEqual(dueRoutines(none, at('2026-12-12T21:00:00Z')).map((d) => d.routine), ['evening'])
})

let n = 0
const habit = (over: Partial<ReminderHabit> = {}): ReminderHabit => ({
  id: `h${++n}`,
  cadence: 'daily',
  weekly_target: null,
  weekly_measure: 'count',
  routine: 'morning',
  archived_at: null,
  ...over,
})
const log = (h: ReminderHabit, local_date: string, over: Partial<ReminderLog> = {}): ReminderLog => ({
  habit_id: h.id,
  local_date,
  value: 1,
  source: 'manual',
  ...over,
})

Deno.test('open practices: daily, rest days, weekly targets, archived and any-time habits', () => {
  const TODAY = '2026-12-09' // a Wednesday
  const meditate = habit()
  const stretch = habit()
  const resting = habit()
  const run = habit({ cadence: 'weekly', weekly_target: 20, weekly_measure: 'sum' })
  const old = habit({ archived_at: '2026-12-01T00:00:00Z' })
  const anyTime = habit({ routine: 'any' })
  const journal = habit({ routine: 'evening' })
  const logs = [
    log(meditate, TODAY),
    log(stretch, '2026-12-08'),
    log(resting, TODAY, { source: 'rest' }),
    log(run, '2026-12-07', { value: 12 }),
    log(run, '2026-12-08', { value: '9' }),
    log(run, '2026-12-06', { value: 50 }), // last week's Sunday
  ]
  const habits = [meditate, stretch, resting, run, old, anyTime, journal]
  assert.deepEqual(openPractices(habits, logs, 'morning', TODAY), { open: 2, total: 4 })
  assert.deepEqual(openPractices(habits, logs, 'evening', TODAY), { open: 1, total: 1 })
  assert.deepEqual(openPractices(habits, [...logs, log(journal, TODAY)], 'evening', TODAY), { open: 0, total: 1 })
  assert.equal(weekStartOf(TODAY), '2026-12-07')
  assert.equal(weekStartOf('2026-12-13'), '2026-12-07')
  assert.equal(weekStartOf('2026-12-14'), '2026-12-14')
})

Deno.test('the message has a count and nothing personal', () => {
  assert.deepEqual(reminderPayload('morning', 3, 3), {
    title: 'Good morning',
    body: '3 morning practices today. Tap to start.',
    url: '#today',
    tag: 'kuteos-morning',
    routine: 'morning',
    open: 3,
    total: 3,
  })
  assert.equal(reminderPayload('evening', 1, 2)?.body, '1 of 2 evening practices still to do. Tap to carry on.')
  assert.equal(reminderPayload('evening', 1, 1)?.body, '1 evening practice today. Tap to start.')
  assert.equal(reminderPayload('morning', 0, 4), null)
  assert.equal(reminderPayload('morning', 0, 0), null)
})

Deno.test('the cron secret is compared exactly', async () => {
  assert.equal(await sameSecret('s3cret-value', 's3cret-value'), true)
  assert.equal(await sameSecret('s3cret-valuf', 's3cret-value'), false)
  assert.equal(await sameSecret('', 's3cret-value'), false)
  assert.equal(await sameSecret('s3cret-value-and-more', 's3cret-value'), false)
  // No secret set means nobody gets in.
  assert.equal(await sameSecret('', ''), false)
})

// ---------------------------------------------------------------------------
// A whole run, against a store and push service in memory
// ---------------------------------------------------------------------------

const B64 = 'B' + 'A'.repeat(86)

function sub(id: string, user_id: string, over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return { id, user_id, endpoint: `https://push.example.com/${id}`, p256dh: B64, auth: 'a'.repeat(22), morning: true, evening: true, last_sent: null, ...over }
}

function world(subs: SubscriptionRow[], profiles: ProfileRow[], practice: Record<string, { habits: ReminderHabit[]; logs: ReminderLog[] }>) {
  const sent: { id: string; key: string }[] = []
  const removed: string[] = []
  const asked: { userId: string; from: string; to: string }[] = []
  const store: ReminderStore = {
    subscriptions: () => Promise.resolve(subs.map((s) => ({ ...s }))),
    profiles: (ids) => Promise.resolve(profiles.filter((p) => ids.includes(p.user_id))),
    practice: (userId, from, to) => {
      asked.push({ userId, from, to })
      return Promise.resolve(practice[userId] ?? { habits: [], logs: [] })
    },
    sent: (id, key) => {
      sent.push({ id, key })
      const s = subs.find((x) => x.id === id)
      if (s) s.last_sent = key
      return Promise.resolve()
    },
    remove: (ids) => {
      removed.push(...ids)
      return Promise.resolve()
    },
  }
  return { store, sent, removed, asked }
}

Deno.test('a run sends the due reminders, removes gone devices and counts the rest', async () => {
  const m1 = habit()
  const m2 = habit()
  const e1 = habit({ routine: 'evening' })
  const subs = [
    sub('ams-phone', 'ams'),
    sub('ams-laptop', 'ams', { evening: false }),
    sub('ams-old', 'ams'),
    sub('ams-flaky', 'ams'),
    sub('ams-off', 'ams', { morning: false }),
    sub('ny-phone', 'ny'), // 07:00 in New York is not due now
    sub('done-phone', 'done'),
    sub('both-off', 'quiet', { morning: false, evening: false }),
  ]
  const profiles: ProfileRow[] = [
    { user_id: 'ams', time_zone: 'Europe/Amsterdam', morning_time: '07:00:00', evening_time: '21:00:00' },
    { user_id: 'ny', time_zone: 'America/New_York', morning_time: '07:00:00', evening_time: '21:00:00' },
    { user_id: 'done', time_zone: 'Europe/London', morning_time: '06:00:00', evening_time: '22:00:00' },
  ]
  const practice = {
    ams: { habits: [m1, m2, e1], logs: [log(m1, '2026-12-12')] },
    done: { habits: [m1], logs: [log(m1, '2026-12-12')] },
  }
  const w = world(subs, profiles, practice)
  const payloads: { id: string; payload: ReminderPayload }[] = []
  const send = (s: SubscriptionRow, payload: ReminderPayload) => {
    payloads.push({ id: s.id, payload })
    if (s.id === 'ams-old') return Promise.resolve({ ok: false, gone: true, status: 410 })
    if (s.id === 'ams-flaky') return Promise.reject(new Error('network down'))
    return Promise.resolve({ ok: true, gone: false, status: 201 })
  }

  const summary = await runReminders(w.store, send, at('2026-12-12T06:00:30Z'))
  assert.deepEqual(summary, { slot: '2026-12-12T06:00:00.000Z', people: 3, due: 2, sent: 2, nothingOpen: 1, gone: 1, failed: 1 })
  assert.deepEqual(payloads.map((p) => p.id).sort(), ['ams-flaky', 'ams-laptop', 'ams-old', 'ams-phone'])
  assert.equal(payloads[0].payload.body, '1 of 2 morning practices still to do. Tap to carry on.')
  assert.deepEqual(w.sent, [{ id: 'ams-phone', key: '2026-12-12/morning' }, { id: 'ams-laptop', key: '2026-12-12/morning' }])
  assert.deepEqual(w.removed, ['ams-old'])
  assert.deepEqual(w.asked, [{ userId: 'ams', from: '2026-12-07', to: '2026-12-12' }, { userId: 'done', from: '2026-12-07', to: '2026-12-12' }])

  // The same run again (a retry) sends nothing new to the devices that got it.
  payloads.length = 0
  const again = await runReminders(w.store, send, at('2026-12-12T06:01:00Z'))
  assert.deepEqual(payloads.map((p) => p.id).sort(), ['ams-flaky', 'ams-old'])
  assert.equal(again.sent, 0)
})

Deno.test('a run when the clocks go back sends the repeated time once', async () => {
  const m1 = habit()
  const subs = [sub('phone', 'u')]
  const profiles: ProfileRow[] = [{ user_id: 'u', time_zone: 'Europe/Amsterdam', morning_time: '02:30', evening_time: '21:00' }]
  const w = world(subs, profiles, { u: { habits: [m1], logs: [] } })
  let sends = 0
  const send = () => {
    sends++
    return Promise.resolve({ ok: true, gone: false, status: 201 })
  }
  for (let t = at('2026-10-24T22:00:00Z'); t <= at('2026-10-25T04:00:00Z'); t += SLOT_MS) await runReminders(w.store, send, t)
  assert.equal(sends, 1)
  assert.deepEqual(w.sent, [{ id: 'phone', key: '2026-10-25/morning' }])
})

Deno.test('a run with no devices asks for nothing else', async () => {
  const w = world([], [], {})
  const summary = await runReminders(w.store, () => Promise.reject(new Error('not called')), at('2026-12-12T06:00:00Z'))
  assert.equal(summary.people, 0)
  assert.equal(w.asked.length, 0)
})
