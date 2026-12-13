import assert from 'node:assert/strict'
import { CONTRACT } from '../contract.ts'
import { type Deps, gymSetRows, processCapture, type SortRequest, type SortResult } from '../pipeline.ts'
import { buildSystemPrompt } from '../prompt.ts'
import { parseSorterOutput } from '../result.ts'
import type { SorterOutput } from '../types.ts'
import { CAPTURE_ID, CATEGORIES, capture, FakeStore, sequentialIds, sorterOutput, toWire } from './fakes.ts'

function setup(store: FakeStore, output: SorterOutput) {
  const requests: SortRequest[] = []
  const deps: Deps = {
    store,
    contract: CONTRACT,
    dailyLimit: 20,
    timeZone: 'Europe/London',
    newId: sequentialIds('new'),
    now: () => new Date('2026-12-09T08:16:00.000Z'),
    sort: (request) => {
      requests.push(request)
      return Promise.resolve<SortResult>({ output, model: 'test', usage: {} })
    },
  }
  return { deps, requests }
}

const workout = (extra: Partial<SorterOutput> = {}) =>
  sorterOutput({
    summary: 'You did legs: squats and leg press.',
    items: [],
    gym_sets: [
      { exercise: 'squats', sets: 3, reps: 5, weight: 80, done_on: null },
      { exercise: 'Leg press', sets: 2, reps: 10, weight: 120, done_on: null },
      { exercise: 'Leg press', sets: 1, reps: 8, weight: 120, done_on: null },
    ],
    ...extra,
  })

Deno.test('a dump that logs a workout saves its sets on the Gym page, named as in the routine', async () => {
  const store = new FakeStore({ capture: capture({ raw_text: 'legs today, squats 3x5 at 80, leg press 120 for 10, 10 and 8' }), categories: CATEGORIES })
  store.routineExercises = ['Squat', 'Leg press', 'Calf raise']
  const { deps, requests } = setup(store, workout())
  const result = await processCapture(deps, CAPTURE_ID)

  assert.equal(result.gym_sets, 6)
  assert.deepEqual(store.gymSets, [
    { local_date: '2026-12-09', exercise: 'Squat', sets: 3, reps: 5, weight: 80 },
    { local_date: '2026-12-09', exercise: 'Leg press', sets: 2, reps: 10, weight: 120 },
    { local_date: '2026-12-09', exercise: 'Leg press', sets: 1, reps: 8, weight: 120 },
  ])
  assert.ok(requests[0].user.includes("<gym_routine>\nExercises in the user's gym routine: Squat, Leg press, Calf raise"))
  assert.equal(store.captures.get(CAPTURE_ID)!.status, 'done')
  // Saved after the dump itself, so a retried failure can't log the same sets twice.
  assert.ok(store.calls.indexOf('saveGymSets') > store.calls.indexOf('finishCapture'))
})

Deno.test('a dump without a workout saves no sets, and no routine leaves the context as it was', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  const { deps, requests } = setup(store, sorterOutput())
  const result = await processCapture(deps, CAPTURE_ID)
  assert.equal(result.gym_sets, undefined)
  assert.equal(store.calls.includes('saveGymSets'), false)
  assert.equal(requests[0].user.includes('<gym_routine>'), false)
})

Deno.test("sets that can't be saved, or a routine that can't be read, don't undo the sort", async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  store.failOn = 'saveGymSets'
  const logs: string[] = []
  const { deps } = setup(store, workout())
  deps.log = (m) => void logs.push(m)
  const result = await processCapture(deps, CAPTURE_ID)
  assert.equal(result.gym_sets, 0)
  assert.equal(store.captures.get(CAPTURE_ID)!.status, 'done')
  assert.ok(logs.includes('gym sets not saved'))

  const other = new FakeStore({ capture: capture(), categories: CATEGORIES })
  other.failOn = 'gymExercises'
  const second = setup(other, workout())
  assert.equal((await processCapture(second.deps, CAPTURE_ID)).gym_sets, 6)
})

Deno.test('logged sets keep a day from the week before the dump, never a later one', () => {
  const rows = gymSetRows(
    [
      { exercise: 'Bench', sets: 1, reps: 8, weight: 60, done_on: '2026-12-08' },
      { exercise: 'Bench', sets: 1, reps: 8, weight: 60, done_on: '2026-12-10' },
      { exercise: 'Bench', sets: 1, reps: 8, weight: 60, done_on: '2026-11-20' },
      { exercise: 'pull-ups', sets: 1, reps: 10, weight: null, done_on: null },
    ],
    ['Pull-up'],
    '2026-12-09',
  )
  assert.deepEqual(rows.map((r) => [r.local_date, r.exercise]), [
    ['2026-12-08', 'Bench'],
    ['2026-12-09', 'Bench'],
    ['2026-12-09', 'Bench'],
    ['2026-12-09', 'Pull-up'],
  ])
})

Deno.test("the sorter's gym sets are read and cleaned; old answers without them read as none", () => {
  const wire = toWire(sorterOutput({ items: [] })) as Record<string, unknown>
  const out = parseSorterOutput(
    JSON.stringify({
      ...wire,
      gym_sets: [
        { exercise: '  Bench   press ', sets: 3, reps: 8, weight_kg: 61.1, done_on: '' },
        { exercise: 'Pull-up', sets: 99, reps: 10, weight_kg: 0, done_on: '2026-12-08' },
        { exercise: '', sets: 3, reps: 5, weight_kg: 50, done_on: '' },
        { exercise: 'Squat', sets: 0, reps: 5, weight_kg: 50, done_on: '' },
        { exercise: 'Row', sets: 3, reps: 8, weight_kg: 50, done_on: '2026-02-30' },
      ],
    }),
    CONTRACT,
  )
  assert.deepEqual(out.gym_sets, [
    { exercise: 'Bench press', sets: 3, reps: 8, weight: 61, done_on: null },
    { exercise: 'Pull-up', sets: 20, reps: 10, weight: null, done_on: '2026-12-08' },
    { exercise: 'Row', sets: 3, reps: 8, weight: 50, done_on: null },
  ])
  const { gym_sets: _, ...older } = wire
  assert.equal(parseSorterOutput(JSON.stringify(older), CONTRACT).gym_sets, undefined)
})

Deno.test('the sorter is told how to log a workout, and the schema asks for gym sets', () => {
  const system = buildSystemPrompt(CONTRACT)
  assert.ok(system.includes('## Workouts'))
  assert.ok(system.includes('`gym_sets`'))
  const schema = CONTRACT.outputSchema as { required: string[]; properties: Record<string, { items: { required: string[] } }> }
  assert.ok(schema.required.includes('gym_sets'))
  assert.deepEqual(schema.properties.gym_sets.items.required, ['exercise', 'sets', 'reps', 'weight_kg', 'done_on'])
})
