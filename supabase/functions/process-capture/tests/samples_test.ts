import assert from 'node:assert/strict'
import { CONTRACT } from '../contract.ts'
import { buildUserMessage } from '../prompt.ts'
import { loadSamples, sampleContext } from '../scripts/sample-context.ts'

Deno.test('there are at least 10 sample dumps, none empty', async () => {
  const samples = await loadSamples()
  assert.ok(samples.length >= 10, `found ${samples.length}`)
  for (const sample of samples) assert.ok(sample.text.trim().length > 0, sample.name)
})

Deno.test('every sample builds a prompt with the shared review context', async () => {
  for (const sample of await loadSamples()) {
    const ctx = sampleContext(sample.text)
    const message = buildUserMessage(ctx, CONTRACT)
    assert.ok(message.includes(sample.text.trim()), sample.name)
    assert.ok(message.includes('<existing_items>\nOpen items'), sample.name)
  }
})
