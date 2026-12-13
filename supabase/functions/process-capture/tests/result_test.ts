import assert from 'node:assert/strict'
import { CONTRACT } from '../contract.ts'
import { ProcessError } from '../errors.ts'
import { parseSorterOutput, readSorterMessage, stripListMarker, validDate } from '../result.ts'
import type { SorterOutput } from '../types.ts'
import { sorterOutput, toWire } from './fakes.ts'

const json = (value: unknown) => JSON.stringify(value)

Deno.test('the contract schema has no union-typed parameters (structured outputs allow 16)', () => {
  const schema = JSON.stringify(CONTRACT.outputSchema)
  assert.ok(!schema.includes('anyOf'))
  assert.ok(!schema.includes('"null"'))
})

Deno.test('a well-formed wire answer converts back to the sorter output', () => {
  const output = sorterOutput()
  assert.deepEqual(parseSorterOutput(json(toWire(output)), CONTRACT), output)
})

Deno.test('every kind round-trips through the wire format', () => {
  for (const kind of CONTRACT.kinds) {
    const data = Object.fromEntries(Object.keys(kind.dataKeys).map((field) => [field, `${field} value`]))
    const output = sorterOutput({
      items: [{ ...sorterOutput().items[1], kind: kind.id, title: `A ${kind.id}`, data }],
    })
    assert.deepEqual(parseSorterOutput(json(toWire(output)), CONTRACT), output, kind.id)
  }
})

Deno.test('wire data: only the item kind fields are kept, "" becomes null', () => {
  const wire = toWire(sorterOutput())
  const task = wire.items[0]
  task.data = { ...task.data, task_effort: '', task_recurring: 'weekly', job_company: 'Acme', idea_next_step: 'x' }
  const output = parseSorterOutput(json(wire), CONTRACT)
  assert.deepEqual(output.items[0].data, { effort: null, recurring: 'weekly', url: null })
})

Deno.test('small slips are tidied instead of failing the dump', () => {
  const output = parseSorterOutput(
    json(
      toWire({
        summary: '  You dumped things.  ',
        items: [
          { ...sorterOutput().items[0], title: '  Call mum ', body: '   ', person: '', due_on: '2026-02-30' },
          { ...sorterOutput().items[1], title: '   ' },
          { ...sorterOutput().items[1], ref: 'n1', priority: 'urgent' },
        ],
        links: [],
        new_categories: [{ name: '  Home   move ', scope: 'life', reason: 'moving soon' }],
      } as unknown as SorterOutput),
    ),
    CONTRACT,
  )
  assert.equal(output.summary, 'You dumped things.')
  assert.equal(output.items.length, 2, 'the blank title is skipped')
  assert.equal(output.items[0].title, 'Call mum')
  assert.equal(output.items[0].body, null)
  assert.equal(output.items[0].person, null)
  assert.equal(output.items[0].due_on, null, 'impossible date dropped')
  assert.equal(output.items[1].ref, 'n1#3', 'duplicate ref made unique')
  assert.equal(output.items[1].priority, 'normal')
  assert.equal(output.new_categories[0].name, 'Home move')
})

Deno.test('an unknown kind or broken JSON is a readable sorter failure', () => {
  const badKind = toWire({ ...sorterOutput(), items: [{ ...sorterOutput().items[0], kind: 'recipe' }] })
  assert.throws(() => parseSorterOutput(json(badKind), CONTRACT), (e: unknown) => {
    assert.ok(e instanceof ProcessError)
    assert.equal(e.code, 'sorter_failed')
    assert.match(e.message, /unknown kind "recipe"/)
    return true
  })
  assert.throws(() => parseSorterOutput('{"summary": "cut off', CONTRACT), /not valid JSON/)
})

Deno.test('validDate accepts only real calendar dates', () => {
  assert.equal(validDate('2026-12-31'), '2026-12-31')
  assert.equal(validDate('2028-02-29'), '2028-02-29')
  assert.equal(validDate('2026-02-29'), null)
  assert.equal(validDate('31/12/2026'), null)
  assert.equal(validDate(null), null)
})

Deno.test('reads the text blocks and ignores thinking', () => {
  const text = json(toWire(sorterOutput()))
  const output = readSorterMessage(
    {
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking' },
        { type: 'text', text: text.slice(0, 20) },
        { type: 'text', text: text.slice(20) },
      ],
    },
    CONTRACT,
  )
  assert.equal(output.items.length, 2)
})

Deno.test('after a server-side fallback, either form of answer is read', () => {
  const text = json(toWire(sorterOutput()))
  // Streaming: the fallback model continues the partial text.
  const continued = readSorterMessage(
    {
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: text.slice(0, 30) }, { type: 'fallback' }, { type: 'text', text: text.slice(30) }],
    },
    CONTRACT,
  )
  assert.equal(continued.summary, sorterOutput().summary)
  // Otherwise: only the text after the boundary is the answer.
  const restarted = readSorterMessage(
    {
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: '{"summary": "partial' }, { type: 'fallback' }, { type: 'text', text }],
    },
    CONTRACT,
  )
  assert.equal(restarted.items.length, 2)
})

Deno.test('a refusal or truncation becomes a readable error', () => {
  assert.throws(
    () =>
      readSorterMessage(
        { stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [] },
        CONTRACT,
      ),
    /declined to sort this dump \(safety category "cyber"\)/,
  )
  assert.throws(
    () => readSorterMessage({ stop_reason: 'refusal', stop_details: null, content: [] }, CONTRACT),
    /declined to sort this dump\. Try rewording/,
  )
  assert.throws(
    () => readSorterMessage({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{' }] }, CONTRACT),
    /too long to sort in one go\. Your dump is saved: split the list into a few smaller dumps/,
  )
})

Deno.test('list markers from a pasted to-do list are stripped, and ticked lines come back done', () => {
  const titles = [
    '[ ] Fix website contact form',
    '[x] Pay electricity bill',
    '- [ ] Call grandma',
    '- [X] Get bike serviced',
    '☐ Clean out garage',
    '☑ Update LinkedIn profile',
    '• Learn Rust (chapters 4-8)',
    '3. Organise photos from Japan trip',
    '12) Read "Thinking in Systems"',
    'Car insurance renewal - compare quotes',
    '2 eggs and milk',
  ]
  const base = sorterOutput().items[0]
  const out = parseSorterOutput(
    json(toWire(sorterOutput({ items: titles.map((title, i) => ({ ...base, ref: `n${i + 1}`, title })) }))),
    CONTRACT,
  )
  assert.deepEqual(out.items.map((i) => [i.title, i.done]), [
    ['Fix website contact form', false],
    ['Pay electricity bill', true],
    ['Call grandma', false],
    ['Get bike serviced', true],
    ['Clean out garage', false],
    ['Update LinkedIn profile', true],
    ['Learn Rust (chapters 4-8)', false],
    ['Organise photos from Japan trip', false],
    ['Read "Thinking in Systems"', false],
    ['Car insurance renewal - compare quotes', false],
    ['2 eggs and milk', false],
  ])
})

Deno.test('the sorter can mark an item done itself; a missing flag means open', () => {
  const [first, second] = sorterOutput().items
  const wire = toWire(sorterOutput({ items: [{ ...first, done: true }, second] }))
  delete (wire.items[1] as { done?: boolean }).done
  const out = parseSorterOutput(json(wire), CONTRACT)
  assert.deepEqual(out.items.map((i) => i.done), [true, false])
})

Deno.test('a title that is only a marker is kept rather than emptied', () => {
  assert.deepEqual(stripListMarker('[x]'), { title: '[x]', ticked: false })
  assert.deepEqual(stripListMarker('  - [x] 1. Pay rent '), { title: 'Pay rent', ticked: true })
  assert.deepEqual(stripListMarker('-5 degrees tonight, bring coat'), { title: '-5 degrees tonight, bring coat', ticked: false })
})
