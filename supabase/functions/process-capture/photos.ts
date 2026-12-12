import { ProcessError } from './errors.ts'
import type { CaptureRow } from './types.ts'

/**
 * Photo dumps (PH2): a photographed handwritten list. The photos are loaded from the
 * private `photos` bucket and sent to the sorter with the prompt, which reads the page and
 * sorts it in the same call.
 */

export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp'

/** One photo, ready to send: base64 data and what kind of image it is. */
export interface SortImage {
  mimeType: ImageMime
  /** Base64, no data: prefix. */
  data: string
  /** Size of the photo itself (before base64). */
  bytes: number
}

/**
 * Gemini takes inline images up to 20 MB for the whole request, prompt and base64 included
 * (Google's image-understanding docs, checked December 2026; larger needs the File API).
 * Base64 adds a third, so the photos together stay under 13 MB (about 17.3 MB as base64),
 * leaving room for the prompt. The app shrinks each photo to 2000 px JPEG, usually well
 * under 1.5 MB, so four pages fit easily. Claude takes up to 5 MB per image.
 */
export const PHOTO_LIMITS = {
  count: 4,
  totalBytes: 13 * 1024 * 1024,
  claudeImageBytes: 5 * 1024 * 1024,
}

/** Reads one file from the `photos` bucket. */
export type LoadPhotoFn = (path: string) => Promise<Uint8Array>

/** The photo paths of a photo dump, or [] for any other dump. */
export function photoPathsOf(capture: CaptureRow): string[] {
  return capture.image_paths?.filter((p) => typeof p === 'string' && p.length > 0) ?? []
}

/**
 * Only photos in the dump owner's own folder ("<user id>/<file>") are read, whoever
 * wrote the paths into the row. Anything else turns the whole dump away.
 */
export function checkPhotoPaths(paths: string[], ownerId: string): void {
  if (paths.length > PHOTO_LIMITS.count) {
    throw new ProcessError(
      `This dump has ${paths.length} photos; Kuteos reads up to ${PHOTO_LIMITS.count} at a time.`,
      422,
      'bad_request',
    )
  }
  const prefix = `${ownerId}/`
  for (const path of paths) {
    const file = path.startsWith(prefix) ? path.slice(prefix.length) : ''
    if (!file || file.includes('/') || file.includes('\\') || file.includes('..')) {
      throw new ProcessError(
        "This dump points at photos outside your own folder, so they weren't read.",
        403,
        'bad_request',
      )
    }
  }
}

/** Loads a photo dump's photos in order, checking each is a real image and the total fits. */
export async function loadPhotos(capture: CaptureRow, ownerId: string, load: LoadPhotoFn): Promise<SortImage[]> {
  const paths = photoPathsOf(capture)
  if (capture.user_id !== ownerId) {
    throw new ProcessError("This dump's photos aren't yours to read.", 403, 'bad_request')
  }
  checkPhotoPaths(paths, ownerId)
  const images: SortImage[] = []
  let total = 0
  for (const [i, path] of paths.entries()) {
    const which = paths.length === 1 ? 'The photo' : `Photo ${i + 1}`
    let bytes: Uint8Array
    try {
      bytes = await load(path)
    } catch {
      throw new ProcessError(
        `${which} of this dump couldn't be loaded. Your dump is saved; try again later.`,
        502,
        'internal',
      )
    }
    const mimeType = imageType(bytes)
    if (!mimeType) {
      throw new ProcessError(`${which} of this dump isn't a JPEG, PNG or WebP image.`, 422, 'bad_request')
    }
    total += bytes.length
    if (total > PHOTO_LIMITS.totalBytes) {
      throw new ProcessError(
        'The photos in this dump are too large to read together. Your dump is saved and no sort was used: try fewer pages per dump.',
        422,
        'bad_request',
      )
    }
    images.push({ mimeType, data: toBase64(bytes), bytes: bytes.length })
  }
  return images
}

/** The image type from the file's first bytes, never from its name. */
export function imageType(bytes: Uint8Array): ImageMime | null {
  const at = (i: number) => bytes[i]
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png'
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  return null
}

export function toBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}
