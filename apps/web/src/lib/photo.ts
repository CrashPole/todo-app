// Photo capture: photograph a handwritten list and it becomes a dump.
// Each photo is shrunk on this device before it goes anywhere: drawn onto a canvas at
// most 2000 px on its longest side and saved again as JPEG. Re-encoding drops the EXIF
// block (camera, time, GPS), so the photo's location never leaves the phone.
//
// The top half is pure (tested in test/photo.test.ts); the bottom half drives the browser.
import type { CaptureRow, ItemRow } from '@kuteos/core'
import { isPhotoDump } from './logic.ts'

/** Photos per dump: a list over several pages. */
export const MAX_PHOTOS = 4
/** Longest side of an uploaded photo, in pixels. */
export const MAX_SIDE = 2000
export const JPEG_QUALITY = 0.8
/** The `photos` bucket's limit per file. */
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024

export interface Size {
  width: number
  height: number
}

/**
 * The size to draw a photo at: scaled down (never up) so its longest side is at most
 * `max`, keeping its shape. Whole pixels, at least 1.
 */
export function fitSize(width: number, height: number, max = MAX_SIDE): Size {
  if (!(width > 0) || !(height > 0)) throw new Error('A photo needs a size')
  const scale = Math.min(1, max / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** Where photo `n` (1 to 4) of a dump lives in the `photos` bucket. */
export function photoPath(userId: string, captureId: string, n: number): string {
  return `${userId}/${captureId}-${n}.jpg`
}

/** The bucket paths for a dump's photos, in order. */
export function photoPaths(userId: string, captureId: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => photoPath(userId, captureId, i + 1))
}

/** Something that may be an image: a File, or a DataTransfer/clipboard item. */
interface Typed {
  type: string
}

export function isImage(file: Typed): boolean {
  return /^image\//i.test(file.type)
}

/** The images among pasted, dropped or picked files. */
export function imageFiles<T extends Typed>(files: Iterable<T> | ArrayLike<T> | null | undefined): T[] {
  return files ? Array.from(files).filter(isImage) : []
}

/** Adds photos up to the limit; `dropped` is how many didn't fit. */
export function addPhotos<T>(current: readonly T[], incoming: readonly T[], max = MAX_PHOTOS): { photos: T[]; dropped: number } {
  const room = Math.max(0, max - current.length)
  return { photos: [...current, ...incoming.slice(0, room)], dropped: Math.max(0, incoming.length - room) }
}

export function tooManyNotice(dropped: number, max = MAX_PHOTOS): string | null {
  if (dropped <= 0) return null
  return `Up to ${max} photos per dump, so ${dropped === 1 ? '1 was' : `${dropped} were`} left out.`
}

export function photoCountLabel(count: number): string {
  return count === 1 ? '1 photo' : `${count} photos`
}

/** Lower JPEG qualities to try, in turn, if a photo still comes out over the bucket's limit. */
export const FALLBACK_QUALITIES = [0.65, 0.5]

/** Signed photo links are valid for an hour; reuse them in memory for 45 minutes. */
export const PHOTO_URL_TTL_MS = 45 * 60_000

export interface CachedPhotoUrl {
  url: string
  expiresAt: number
}

/** Splits requested photo paths into fresh cached URLs and paths that still need signing. */
export function splitCachedUrls(
  paths: readonly string[],
  cache: ReadonlyMap<string, CachedPhotoUrl>,
  now = Date.now(),
): { urls: Record<string, string>; missing: string[] } {
  const urls: Record<string, string> = {}
  const missing: string[] = []
  const seen = new Set<string>()
  for (const path of paths) {
    if (!path || seen.has(path)) continue
    seen.add(path)
    const entry = cache.get(path)
    if (entry && entry.expiresAt > now) urls[path] = entry.url
    else missing.push(path)
  }
  return { urls, missing }
}

export type TrayGroup =
  | { kind: 'photo'; capture: CaptureRow; items: ItemRow[] }
  | { kind: 'plain'; items: ItemRow[] }

/**
 * Groups unreviewed tray items so every item from the same photo dump sits beside its
 * photos, in the order its newest item appears. Other items stay together in order.
 */
export function trayGroups(items: readonly ItemRow[], captures: readonly CaptureRow[]): TrayGroup[] {
  const photoCaptures = new Map<string, CaptureRow>()
  for (const capture of captures) {
    if (isPhotoDump(capture)) photoCaptures.set(capture.id, capture)
  }
  const groups: TrayGroup[] = []
  const byCapture = new Map<string, { kind: 'photo'; capture: CaptureRow; items: ItemRow[] }>()
  for (const item of items) {
    const capture = item.capture_id ? photoCaptures.get(item.capture_id) : undefined
    if (capture) {
      let group = byCapture.get(capture.id)
      if (!group) {
        group = { kind: 'photo', capture, items: [] }
        byCapture.set(capture.id, group)
        groups.push(group)
      }
      group.items.push(item)
    } else {
      const last = groups.at(-1)
      if (last?.kind === 'plain') last.items.push(item)
      else groups.push({ kind: 'plain', items: [item] })
    }
  }
  return groups
}

/**
 * Whether the desktop app's camera button should offer a choice between picking a file
 * and using the webcam. Phones already offer both through the native file picker.
 */
export function webcamChoice(
  devices: readonly { kind: string }[] | null,
  hasGetUserMedia: boolean,
  desktop: boolean,
): boolean {
  if (!desktop || !hasGetUserMedia) return false
  // Before camera permission is granted, some webviews return an empty list: still offer it.
  if (!devices || devices.length === 0) return true
  return devices.some((d) => d.kind === 'videoinput')
}

/** Plain-language reason the webcam couldn't start, from getUserMedia's error. */
export function cameraNotice(err: unknown): string {
  const name = (err as { name?: unknown } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return "Kuteos isn't allowed to use the camera. Allow camera access in your system settings, or choose a photo file instead."
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'No webcam was found on this computer. Choose a photo file instead.'
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'The webcam is in use by another app. Close it there, or choose a photo file instead.'
  }
  return "Couldn't open the webcam. Choose a photo file instead."
}

// ---------- Browser ----------

interface Decoded {
  source: CanvasImageSource
  width: number
  height: number
  close(): void
}

/** Decodes an image the right way up (EXIF orientation applied). */
async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
    } catch {
      // Older Safari: fall back to an <img>.
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} }
  } finally {
    URL.revokeObjectURL(url)
  }
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not save the photo'))), 'image/jpeg', quality),
  )
}

/**
 * Shrinks a photo for upload: longest side at most 2000 px, JPEG at about 0.8, no EXIF.
 * Throws if the browser can't read the image (for example HEIC on a computer).
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const image = await decode(file)
  try {
    const size = fitSize(image.width, image.height)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No canvas')
    // JPEG has no transparency: put a screenshot's clear parts on white, not black.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, size.width, size.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image.source, 0, 0, size.width, size.height)
    let blob = await canvasBlob(canvas, JPEG_QUALITY)
    for (const quality of FALLBACK_QUALITIES) {
      if (blob.size <= MAX_PHOTO_BYTES) break
      blob = await canvasBlob(canvas, quality)
    }
    if (blob.size > MAX_PHOTO_BYTES) throw new Error('The photo is too large')
    return blob
  } finally {
    image.close()
  }
}

export const PHOTO_UNREADABLE = "Couldn't read that photo. Try a JPEG or PNG, or take it again."

/** Checks whether the desktop app should offer the webcam alongside the file picker. */
export async function hasWebcam(desktop: boolean): Promise<boolean> {
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  const canCapture = typeof media?.getUserMedia === 'function'
  if (!desktop || !canCapture) return false
  if (typeof media?.enumerateDevices !== 'function') return true
  try {
    const devices = await media.enumerateDevices()
    return webcamChoice(devices, true, true)
  } catch {
    return true
  }
}

/** Captures the current webcam video frame as a JPEG ready for `shrinkPhoto`. */
export async function captureVideoFrame(video: HTMLVideoElement): Promise<Blob> {
  const width = video.videoWidth
  const height = video.videoHeight
  const size = fitSize(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No canvas')
  ctx.drawImage(video, 0, 0, size.width, size.height)
  return canvasBlob(canvas, JPEG_QUALITY)
}
