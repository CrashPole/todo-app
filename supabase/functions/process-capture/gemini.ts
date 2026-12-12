import { photoOutputSchema } from './contract.ts'
import { ProcessError, tooLongToSortError } from './errors.ts'
import type { SortFn, SortRequest } from './pipeline.ts'
import { parseSorterOutput } from './result.ts'
import type { Effort, SorterContract, SorterOutput } from './types.ts'

/** Default Gemini model for sorting dumps. Override with SORTER_MODEL. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
const MAX_OUTPUT_TOKENS = 32_000
const DEFAULT_DEADLINE_MS = 140_000

/** Waits before each retry when Gemini is briefly busy or unreachable. */
const RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000]
/** Gemini's passing troubles. A 429 is left out: it usually means the allowance is used up. */
const RETRY_STATUSES = new Set([500, 502, 503, 504])

export type GeminiThinkingLevel = 'LOW' | 'MEDIUM' | 'HIGH'

export interface GeminiSorterOptions {
  contract: SorterContract
  apiKey: string
  model?: string
  effort?: Effort
  /** The time limit for the whole sort, retries included. */
  deadlineMs?: number
  retryDelaysMs?: readonly number[]
  fetchImpl?: typeof fetch
}

export interface GeminiPart {
  text?: string
  thought?: boolean
}

export interface GeminiCandidate {
  content?: { parts?: GeminiPart[] }
  finishReason?: string
}

export interface GeminiResponse {
  candidates?: GeminiCandidate[]
  promptFeedback?: { blockReason?: string }
  usageMetadata?: Record<string, unknown>
  modelVersion?: string
}

/** Maps Kuteos effort levels onto Gemini 3.8 Flash's supported thinking levels (LOW/MEDIUM/HIGH). */
export function geminiThinkingLevel(effort?: Effort): GeminiThinkingLevel {
  if (effort === 'low') return 'LOW'
  if (effort === 'high' || effort === 'xhigh' || effort === 'max') return 'HIGH'
  return 'MEDIUM'
}

export function buildGeminiRequest(
  request: SortRequest,
  contract: SorterContract,
  model: string,
  effort?: Effort,
): Record<string, unknown> {
  const images = request.images ?? []
  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    // Standard JSON Schema (supports additionalProperties: false without OpenAPI conversion).
    // With photos it asks for the transcript first.
    responseJsonSchema: images.length ? photoOutputSchema(contract) : contract.outputSchema,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
  }
  if (effort !== undefined || /^gemini-[34]\b/.test(model)) {
    generationConfig.thinkingConfig = { thinkingLevel: geminiThinkingLevel(effort) }
  }
  return {
    systemInstruction: { parts: [{ text: request.system }] },
    // Photos go inline, in page order, before the text (as Google recommends for one image or more).
    contents: [
      {
        role: 'user',
        parts: [
          ...images.map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } })),
          { text: request.user },
        ],
      },
    ],
    generationConfig,
  }
}

export function createGeminiSorter(options: GeminiSorterOptions): SortFn {
  const model = options.model?.trim() || DEFAULT_GEMINI_MODEL
  const deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS
  const retryDelays = options.retryDelaysMs ?? RETRY_DELAYS_MS
  const fetchImpl = options.fetchImpl ?? fetch

  return async (request) => {
    const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`
    const body = JSON.stringify(buildGeminiRequest(request, options.contract, model, options.effort))
    const signal = AbortSignal.timeout(deadlineMs)
    let response: Response
    for (let attempt = 0; ; attempt++) {
      const lastTry = attempt >= retryDelays.length
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': options.apiKey,
          },
          body,
          signal,
        })
        if (lastTry || !RETRY_STATUSES.has(response.status)) break
        await response.body?.cancel()
      } catch (error) {
        if (lastTry || signal.aborted || isTimeout(error)) throw describeNetworkError(error)
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]))
    }

    let payload: unknown
    try {
      payload = await response.json()
    } catch {
      if (!response.ok) throw describeHttpError(response.status, null)
      throw new ProcessError(
        'Gemini returned an unreadable response. Your dump is saved and can be sorted later.',
        502,
        'sorter_failed',
      )
    }

    if (!response.ok) throw describeHttpError(response.status, payload)

    const data = payload as GeminiResponse
    return {
      output: readGeminiResponse(data, options.contract),
      model: typeof data.modelVersion === 'string' && data.modelVersion ? data.modelVersion : model,
      usage: pickUsage(data.usageMetadata),
    }
  }
}

const SAFETY_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
  'IMAGE_SAFETY',
])

export function readGeminiResponse(response: GeminiResponse, contract: SorterContract): SorterOutput {
  const blockReason = response.promptFeedback?.blockReason
  if (blockReason) {
    throw new ProcessError(
      `The sorter declined to sort this dump (safety: ${blockReason}). Try rewording it, or split out the part that might have triggered this.`,
      502,
      'sorter_failed',
    )
  }
  const candidate = response.candidates?.[0]
  if (!candidate) {
    throw new ProcessError(
      "The sorter didn't return an answer. Your dump is saved and can be sorted later.",
      502,
      'sorter_failed',
    )
  }
  if (candidate.finishReason === 'MAX_TOKENS') {
    throw tooLongToSortError()
  }
  if (candidate.finishReason && SAFETY_REASONS.has(candidate.finishReason)) {
    throw new ProcessError(
      `The sorter declined to sort this dump (safety: ${candidate.finishReason}). Try rewording it, or split out the part that might have triggered this.`,
      502,
      'sorter_failed',
    )
  }

  const text = (candidate.content?.parts ?? [])
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text!)
    .join('')
  return parseSorterOutput(text, contract)
}

const USAGE_KEYS = [
  'promptTokenCount',
  'candidatesTokenCount',
  'thoughtsTokenCount',
  'cachedContentTokenCount',
  'totalTokenCount',
] as const

/** Token counts only, safe to log without leaking anything from the dump. */
function pickUsage(meta: Record<string, unknown> | undefined): Record<string, number> {
  if (!meta || typeof meta !== 'object') return {}
  const usage: Record<string, number> = {}
  for (const key of USAGE_KEYS) {
    if (typeof meta[key] === 'number') usage[key] = meta[key]
  }
  return usage
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

function describeNetworkError(error: unknown): ProcessError {
  const fail = (message: string) => new ProcessError(message, 502, 'sorter_failed')
  if (isTimeout(error)) {
    return fail('Sorting took too long. Your dump is saved — try again, or split it into smaller parts.')
  }
  return fail("Couldn't reach Gemini. Your dump is saved and can be sorted later.")
}

function describeHttpError(status: number, body: unknown): ProcessError {
  const fail = (message: string) => new ProcessError(message, 502, 'sorter_failed')
  const err = (body as { error?: { status?: unknown; message?: unknown } } | null)?.error
  const apiStatus = typeof err?.status === 'string' ? err.status : ''
  const apiMessage = typeof err?.message === 'string' ? err.message : ''

  if (status === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
    return fail("Gemini's rate limit or allowance has been reached. Your dump is saved and can be sorted later.")
  }
  if (status === 401 || status === 403 || apiStatus === 'UNAUTHENTICATED' || apiStatus === 'PERMISSION_DENIED') {
    if (/quota|billing|budget|limit|cap|allowance|credit/i.test(apiMessage)) {
      return fail(
        'Sorting is paused because the Gemini spending limit or allowance has been reached. Your dump is saved and can be sorted later.',
      )
    }
    return fail("The sorter isn't set up: the Gemini API key is missing or not valid.")
  }
  if (status === 400) {
    return fail(`The sorter rejected the request${apiMessage ? `: ${apiMessage}` : '.'}`)
  }
  if (status >= 500) {
    return fail('Gemini is overloaded or having trouble right now. Your dump is saved and can be sorted later.')
  }
  return fail(`The sorter failed (${status})${apiMessage ? `: ${apiMessage}` : '.'}`)
}
