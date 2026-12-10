import assert from 'node:assert/strict'
import { DEFAULT_DAILY_LIMIT, dailyLimit } from '../limit.ts'

Deno.test('the daily limit is 20 unless SORTER_DAILY_LIMIT is a whole number', () => {
  assert.equal(DEFAULT_DAILY_LIMIT, 20)
  assert.equal(dailyLimit(undefined), 20)
  assert.equal(dailyLimit(' 5 '), 5)
  assert.equal(dailyLimit('0'), 0)
  for (const bad of ['', 'lots', '-1', '2.5', '1e9', '99999999999']) assert.equal(dailyLimit(bad), 20, bad)
})
