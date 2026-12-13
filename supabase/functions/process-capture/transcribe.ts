// Voice dumps that came without words: Gemini writes the recording out, so a take whose live
// text failed, or one made where there is no live text, is still sorted. Only the recording is
// sent. The words are saved on the dump at once, so a retry of the sort doesn't pay for them again.

import { ProcessError } from './errors.ts'
import { DEFAULT_GEMINI_MODEL } from './gemini.ts'
import { toBase64 } from './photos.ts'
import type { TranscribeFn } from './pipeline.ts'
import type { CaptureRow } from './types.ts'

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'

/** Gemini takes up to 20 MB inline; a voice dump is far smaller (the app stops at its time limit). */
export const MAX_AUDIO_BYTES = 15 * 1024 * 1024

export const TRANSCRIBE_PROMPT =
  'Write out this voice note word for word, in the language it is spoken in, as plain text. ' +
  'No title, timestamps, speaker labels or comments of your own. If nobody speaks, answer with nothing.'

/**
 * The recording's type for Gemini, from the file name the app gave it. Then the video type of
 * the same container: Gemini reads a video's sound too, if it turns the audio type down.
 */
export function audioTypes(path: string): string[] {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  switch (ext) {
    case 'm4a':
    case 'mp4':
      return ['audio/mp4', 'video/mp4']
    case 'aac':
      return ['audio/aac']
    case 'ogg':
      return ['audio/ogg']
    case 'mp3':
      return ['audio/mp3']
    case 'wav':
      return ['audio/wav']
    default:
      return ['audio/webm', 'video/webm']
  }
}

/** Whether the path is in the user's own folder of the voice bucket, named as the app names it. */
export function ownAudioPath(path: string, userId: string): boolean {
  return path.startsWith(`${userId}/`) && /^[\w-]+\/[\w-]+\.[a-z0-9]{2,4}$/i.test(path)
}

export function buildTranscribeRequest(mimeType: string, data: string, model: string): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = { temperature: 0, maxOutputTokens: 8192 }
  if (/^gemini-[34]\b/.test(model)) generationConfig.thinkingConfig = { thinkingLevel: 'LOW' }
  return {
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data } }, { text: TRANSCRIBE_PROMPT }] }],
    generationConfig,
  }
}

/** The words in Gemini's answer, without any thinking it shows. */
export function readTranscript(payload: unknown): string {
  const parts =
    (payload as { candidates?: { content?: { parts?: { text?: unknown; thought?: unknown }[] } }[] } | null)
      ?.candidates?.[0]?.content?.parts ?? []
  return parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text as string)
    .join('')
    .trim()
}

export interface TranscriberOptions {
  apiKey: string
  model?: string
  fetchImpl?: typeof fetch
  deadlineMs?: number
}

export interface TranscriberIO {
  userId: string
  /** The recording, downloaded as the signed-in user (the bucket's own-folder rule applies too). */
  loadAudio(path: string): Promise<Uint8Array>
  /** Keeps the words on the dump before it is sorted. */
  saveTranscript(captureId: string, text: string): Promise<void>
}

const couldNot = () =>
  new ProcessError("Couldn't write out the recording right now. It's saved; try again later.", 502, 'sorter_failed')

export function createGeminiTranscriber(options: TranscriberOptions, io: TranscriberIO): TranscribeFn {
  const model = options.model?.trim() || DEFAULT_GEMINI_MODEL
  const fetchImpl = options.fetchImpl ?? fetch
  return async (capture: CaptureRow) => {
    const path = capture.audio_path ?? ''
    if (!ownAudioPath(path, io.userId)) throw new ProcessError("This recording can't be read.", 400, 'bad_request')
    const bytes = await io.loadAudio(path)
    if (!bytes.length) throw new ProcessError('This recording is empty.', 422, 'bad_request')
    if (bytes.length > MAX_AUDIO_BYTES) throw new ProcessError('This recording is too long to write out.', 422, 'bad_request')
    const data = toBase64(bytes)
    const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`
    const types = audioTypes(path)
    for (const [i, mimeType] of types.entries()) {
      let res: Response
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
          body: JSON.stringify(buildTranscribeRequest(mimeType, data, model)),
          signal: AbortSignal.timeout(options.deadlineMs ?? 60_000),
        })
      } catch {
        throw couldNot()
      }
      // A type Gemini doesn't take comes back as 400: try the next way of sending it.
      if (res.status === 400 && i < types.length - 1) {
        await res.body?.cancel()
        continue
      }
      if (!res.ok) {
        await res.body?.cancel()
        throw couldNot()
      }
      const text = readTranscript(await res.json().catch(() => null))
      if (!text) throw new ProcessError('No words could be heard in this recording.', 422, 'bad_request')
      await io.saveTranscript(capture.id, text)
      return text
    }
    throw couldNot()
  }
}
