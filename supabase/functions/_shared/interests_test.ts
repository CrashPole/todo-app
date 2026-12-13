import assert from 'node:assert/strict'
import { parseInterests } from './interests.ts'

Deno.test('parseInterests strips ORCIDs, list bullets, quotes, and duplicates', () => {
  const raw = [
    '- 0000-0002-1825-0097',
    'https://orcid.org/0000-0002-1825-009X',
    '1. "Military psychology"',
    'military psychology',
    'sleep science, urban design',
    'Thinking, Fast and Slow: a long title with commas that stays whole',
  ].join('\n')

  assert.deepEqual(parseInterests(raw, { max: 6 }), [
    'Military psychology',
    'sleep science',
    'urban design',
    'Thinking, Fast and Slow: a long title with commas that stays whole',
  ])
})

Deno.test('parseInterests splitList mode handles bullets, commas, length bounds, and ORCIDs', () => {
  const raw = '- 0000-0002-1825-0097\n- Behavioural economics\n- behavioural economics, AI safety; x; Turkish history • stoicism • climate'
  assert.deepEqual(
    parseInterests(raw, { max: 4, minLen: 3, maxLen: 60, clip: false, splitList: true }),
    ['Behavioural economics', 'AI safety', 'Turkish history', 'stoicism'],
  )
})

Deno.test('parseInterests keeps a leading number that is not a list number', () => {
  assert.deepEqual(parseInterests('1.5 degree warming\n2) carbon markets\n•stoicism', { max: 4 }), [
    '1.5 degree warming',
    'carbon markets',
    'stoicism',
  ])
})
