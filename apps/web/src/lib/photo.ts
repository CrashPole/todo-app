// Photo capture: photograph a handwritten list and it becomes a dump.
// Each photo is shrunk on this device before it goes anywhere: drawn onto a canvas at
// most 2000 px on its longest side and saved again as JPEG. Re-encoding drops the EXIF
// block (camera, time, GPS), so the photo's location never leaves the phone.
//
// The top half is pure (tested in test/photo.test.ts); the bottom half drives the browser.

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
