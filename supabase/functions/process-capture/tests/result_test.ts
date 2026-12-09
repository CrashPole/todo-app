import assert from 'node:assert/strict'
import { CONTRACT } from '../contract.ts'
import { ProcessError } from '../errors.ts'
import { parseSorterOutput, readSorterMessage, validDate } from '../result.ts'
import { sorterOutput } from './fakes.ts'

const json = (value: unknown) => JSON.stringify(value)

Deno.test('a well-formed answer parses as is', () => {
  const output = sorterOutput()
  assert.deepEqual(parseSorterOutput(json(output), CONTRACT), output)
})

Deno.test('small slips are tidied instead of failing the dump', () => {
  const output = parseSorterOutput(
    json({
      summary: '  You dumped things.  ',
      items: [
        { ...sorterOutput().items[0], title: '  Call mum ', body: '   ', person: '', due_on: '2026-02-30' },
        { ...sorterOutput().items[1], title: '   ' },
        { ...sorterOutput().items[1], ref: 'n1', priority: 'urgent' },
      ],
      links: [],
      new_categories: [{ name: '  Home   move ', scope: 'life', reason: 'moving soon' }],
    }),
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
  const badKind = { ...sorterOutput(), items: [{ ...sorterOutput().items[0], kind: 'recipe' }] }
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
  const text = json(sorterOutput())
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
  const text = json(sorterOutput())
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
    /too long to sort in one go/,
  )
})
