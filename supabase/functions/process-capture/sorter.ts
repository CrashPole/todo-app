import Anthropic from '@anthropic-ai/sdk'
import { ProcessError } from './errors.ts'
import type { SortFn } from './pipeline.ts'
import { readSorterMessage } from './result.ts'
import type { Effort, SorterContract } from './types.ts'

/** The model that sorts dumps. */
export const SORTER_MODEL = 'claude-opus-5-5'

/**
 * Effort is set explicitly (Opus 5.5 defaults to "medium"). Sorting a dump is extraction with
 * some judgement; "medium" keeps a long ramble well inside the Edge Function time limit.
 * Override with the SORTER_EFFORT secret to compare.
 */
export const DEFAULT_EFFORT: Effort = 'medium'

/**
 * Give up before the Edge Function is killed (150 s wall clock on the free plan, 400 s on
 * paid), so the capture is marked failed rather than left in "sorting". Override with
 * SORTER_DEADLINE_MS.
 */
export const DEFAULT_DEADLINE_MS = 140_000

export interface ClaudeSorterOptions {
  contract: SorterContract
  apiKey?: string
  effort?: Effort
  deadlineMs?: number
  client?: Anthropic
}

export function createClaudeSorter(options: ClaudeSorterOptions): SortFn {
  const client = options.client ?? new Anthropic(options.apiKey ? { apiKey: options.apiKey } : {})
  const effort = options.effort ?? DEFAULT_EFFORT
  const deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS

  return async ({ system, user }) => {
    let message: Anthropic.Beta.BetaMessage
    try {
      // Streamed so a long answer never hits an HTTP idle timeout; finalMessage() collects it.
      const stream = client.beta.messages.stream(
        {
          model: SORTER_MODEL,
          max_tokens: 32_000,
          thinking: { type: 'adaptive' },
          output_config: {
            effort,
            format: { type: 'json_schema', schema: options.contract.outputSchema },
          },
          // The system prompt only depends on the contract, so it is cached across dumps.
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: user }],
          // If a safety classifier declines, the API retries on the model Anthropic
          // recommends for that refusal category, inside the same request.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        },
        { signal: AbortSignal.timeout(deadlineMs) },
      )
      message = await stream.finalMessage()
    } catch (error) {
      throw describeApiError(error)
    }
    return {
      output: readSorterMessage(message, options.contract),
      model: message.model,
      usage: { ...message.usage },
    }
  }
}

function describeApiError(error: unknown): ProcessError {
  const fail = (message: string) => new ProcessError(message, 502, 'sorter_failed')
  if (error instanceof Anthropic.APIUserAbortError || error instanceof Anthropic.APIConnectionTimeoutError) {
    return fail('Sorting took too long. Try again, or split the dump into smaller parts.')
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return fail("The sorter isn't set up: the Anthropic API key is missing or not valid.")
  }
  if (error instanceof Anthropic.RateLimitError) {
    return fail('The sorter is busy right now (rate limit). Try again in a minute.')
  }
  if (error instanceof Anthropic.OverloadedError || error instanceof Anthropic.InternalServerError) {
    return fail('Claude is overloaded or having trouble right now. Try again shortly.')
  }
  if (error instanceof Anthropic.BadRequestError) {
    return fail(`The sorter rejected the request: ${error.message}`)
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return fail("Couldn't reach Claude. Try again shortly.")
  }
  if (error instanceof Anthropic.APIError) {
    return fail(`The sorter failed (${error.status ?? 'no status'}): ${error.message}`)
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return fail('Sorting took too long. Try again, or split the dump into smaller parts.')
  }
  return fail(`The sorter failed: ${error instanceof Error ? error.message : String(error)}`)
}

export function parseEffort(value: string | undefined): Effort | undefined {
  const efforts: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
  return efforts.find((e) => e === value)
}
