import Anthropic from '@anthropic-ai/sdk'
import { photoOutputSchema } from './contract.ts'
import { ProcessError } from './errors.ts'
import { PHOTO_LIMITS } from './photos.ts'
import { createGeminiSorter, DEFAULT_GEMINI_MODEL } from './gemini.ts'
import type { SortFn } from './pipeline.ts'
import { readSorterMessage } from './result.ts'
import type { Effort, SorterContract } from './types.ts'

export { createGeminiSorter, DEFAULT_GEMINI_MODEL }

export type SorterProvider = 'gemini' | 'claude'

/** Default Claude model when SORTER_PROVIDER=claude (or when GEMINI_API_KEY is unset). */
export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5'

/**
 * Effort is set explicitly. Sorting a dump is extraction with some judgement; "medium"
 * keeps a long ramble well inside the Edge Function time limit. Override with SORTER_EFFORT.
 */
export const DEFAULT_EFFORT: Effort = 'medium'

/**
 * Give up before the Edge Function is killed (150 s wall clock on the free plan, 400 s on
 * paid), so the capture is marked failed rather than left in "sorting". Override with
 * SORTER_DEADLINE_MS.
 */
export const DEFAULT_DEADLINE_MS = 140_000

export interface SorterConfig {
  provider: SorterProvider
  apiKey?: string
  model: string
  effort?: Effort
  deadlineMs?: number
}

export interface ResolveSorterOptions {
  provider?: SorterProvider
  model?: string
  effort?: Effort
  deadlineMs?: number
  /** Local review scripts can use the Claude SDK's own credential chain (`ant auth login`). */
  allowMissingClaudeKey?: boolean
}

/**
 * Chooses the sorter provider, model and credentials from environment secrets.
 *
 * `SORTER_PROVIDER` ("gemini" or "claude") wins when set. Without it, Gemini is used when
 * `GEMINI_API_KEY` is present, otherwise Claude. Never falls back from Gemini to Claude.
 */
export function resolveSorterConfig(
  env: (name: string) => string | undefined,
  options: ResolveSorterOptions = {},
): SorterConfig {
  const rawProvider = env('SORTER_PROVIDER')?.trim()
  let provider: SorterProvider
  if (options.provider) {
    provider = options.provider
  } else if (rawProvider) {
    const parsed = parseProvider(rawProvider)
    if (!parsed) {
      throw new ProcessError(
        `Unknown SORTER_PROVIDER "${rawProvider}". Use "gemini" or "claude".`,
        500,
        'internal',
      )
    }
    provider = parsed
  } else {
    provider = env('GEMINI_API_KEY')?.trim() ? 'gemini' : 'claude'
  }

  let apiKey: string | undefined
  if (provider === 'gemini') {
    apiKey = env('GEMINI_API_KEY')?.trim()
    if (!apiKey) {
      throw new ProcessError("The sorter isn't set up yet (GEMINI_API_KEY is missing).", 500, 'internal')
    }
  } else {
    apiKey = env('ANTHROPIC_API_KEY')?.trim()
    if (!apiKey && !options.allowMissingClaudeKey) {
      throw new ProcessError("The sorter isn't set up yet (ANTHROPIC_API_KEY is missing).", 500, 'internal')
    }
  }

  const defaultModel = provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_CLAUDE_MODEL
  const model = options.model?.trim() || env('SORTER_MODEL')?.trim() || defaultModel
  const effort = options.effort ?? parseEffort(env('SORTER_EFFORT')?.trim())
  const rawDeadline = Number(env('SORTER_DEADLINE_MS'))
  const deadlineMs =
    options.deadlineMs ?? (Number.isFinite(rawDeadline) && rawDeadline > 0 ? rawDeadline : undefined)

  return { provider, apiKey, model, effort, deadlineMs }
}

export interface CreateSorterOptions extends SorterConfig {
  contract: SorterContract
  fetchImpl?: typeof fetch
  anthropicClient?: Anthropic
}

/** Creates the configured provider's sorter. Never falls back from Gemini to Claude. */
export function createSorter(options: CreateSorterOptions): SortFn {
  if (options.provider === 'gemini') {
    if (!options.apiKey) {
      throw new ProcessError("The sorter isn't set up yet (GEMINI_API_KEY is missing).", 500, 'internal')
    }
    return createGeminiSorter({
      contract: options.contract,
      apiKey: options.apiKey,
      model: options.model,
      effort: options.effort,
      deadlineMs: options.deadlineMs,
      fetchImpl: options.fetchImpl,
    })
  }
  return createClaudeSorter({
    contract: options.contract,
    apiKey: options.apiKey,
    model: options.model,
    effort: options.effort,
    deadlineMs: options.deadlineMs,
    client: options.anthropicClient,
  })
}

export interface ClaudeSorterOptions {
  contract: SorterContract
  apiKey?: string
  model?: string
  effort?: Effort
  deadlineMs?: number
  client?: Anthropic
}

export function createClaudeSorter(options: ClaudeSorterOptions): SortFn {
  const client = options.client ?? new Anthropic(options.apiKey ? { apiKey: options.apiKey } : {})
  const model = options.model?.trim() || DEFAULT_CLAUDE_MODEL
  const effort = options.effort ?? DEFAULT_EFFORT
  const deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS

  return async ({ system, user, images = [] }) => {
    if (images.some((image) => image.bytes > PHOTO_LIMITS.claudeImageBytes)) {
      throw new ProcessError(
        `A photo in this dump is over ${PHOTO_LIMITS.claudeImageBytes / 1024 / 1024} MB, too large for Claude to read. Your dump is saved: take the photo again, or try fewer pages.`,
        422,
        'bad_request',
      )
    }
    // Photos go as image blocks, in page order, before the text.
    const content: Anthropic.Beta.BetaContentBlockParam[] | string = images.length
      ? [
        ...images.map((image) => ({
          type: 'image' as const,
          source: { type: 'base64' as const, media_type: image.mimeType, data: image.data },
        })),
        { type: 'text' as const, text: user },
      ]
      : user
    const schema = images.length ? photoOutputSchema(options.contract) : options.contract.outputSchema
    let message: Anthropic.Beta.BetaMessage
    try {
      // Streamed so a long answer never hits an HTTP idle timeout; finalMessage() collects it.
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: 32_000,
          thinking: { type: 'adaptive' },
          output_config: {
            effort,
            format: { type: 'json_schema', schema },
          },
          // The system prompt only depends on the contract, so it is cached across dumps.
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content }],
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

export function parseProvider(value: string | undefined): SorterProvider | undefined {
  const norm = value?.trim().toLowerCase()
  return norm === 'gemini' || norm === 'claude' ? norm : undefined
}

export function parseEffort(value: string | undefined): Effort | undefined {
  const efforts: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']
  return efforts.find((e) => e === value)
}
