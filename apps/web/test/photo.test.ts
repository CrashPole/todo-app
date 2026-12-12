import type { CaptureRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { captureState, isAudioOnly, isPhotoDump, retryLabel } from '../src/lib/logic.ts'
import {
  addPhotos,
  fitSize,
  imageFiles,
  isImage,
  MAX_PHOTOS,
  MAX_SIDE,
  photoCountLabel,
  photoPath,
  photoPaths,
  tooManyNotice,
} from '../src/lib/photo.ts'

describe('photo sizing', () => {
  it('shrinks a phone photo so its longest side is 2000 px, keeping its shape', () => {
    expect(MAX_SIDE).toBe(2000)
    expect(fitSize(4032, 3024)).toEqual({ width: 2000, height: 1500 })
    expect(fitSize(3024, 4032)).toEqual({ width: 1500, height: 2000 })
    expect(fitSize(8000, 8000)).toEqual({ width: 2000, height: 2000 })
  })

  it('never makes a small photo bigger', () => {
    expect(fitSize(1200, 900)).toEqual({ width: 1200, height: 900 })
    expect(fitSize(2000, 1000)).toEqual({ width: 2000, height: 1000 })
    expect(fitSize(1, 1)).toEqual({ width: 1, height: 1 })
  })

  it('rounds to whole pixels and keeps a very thin image at least 1 px wide', () => {
    expect(fitSize(4001, 3001)).toEqual({ width: 2000, height: 1500 })
    expect(fitSize(3000, 1999)).toEqual({ width: 2000, height: 1333 })
    expect(fitSize(100_000, 10)).toEqual({ width: 2000, height: 1 })
  })

  it('takes another longest side', () => {
    expect(fitSize(4000, 3000, 1000)).toEqual({ width: 1000, height: 750 })
  })

  it('refuses an image without a size', () => {
    expect(() => fitSize(0, 100)).toThrow()
    expect(() => fitSize(100, Number.NaN)).toThrow()
  })
})

describe('photo paths', () => {
  it('puts photo n of a dump in the user folder as <capture id>-<n>.jpg', () => {
    expect(photoPath('user-1', 'cap-9', 1)).toBe('user-1/cap-9-1.jpg')
    expect(photoPaths('user-1', 'cap-9', 3)).toEqual(['user-1/cap-9-1.jpg', 'user-1/cap-9-2.jpg', 'user-1/cap-9-3.jpg'])
    expect(photoPaths('u', 'c', 0)).toEqual([])
  })
})

describe('picking photos', () => {
  const file = (type: string) => ({ type })

  it('keeps only images from picked, pasted or dropped files', () => {
    expect(isImage(file('image/jpeg'))).toBe(true)
    expect(isImage(file('image/HEIC'))).toBe(true)
    expect(isImage(file('application/pdf'))).toBe(false)
    expect(isImage(file(''))).toBe(false)
    expect(imageFiles([file('image/png'), file('text/plain'), file('image/webp')])).toEqual([
      file('image/png'),
      file('image/webp'),
    ])
    expect(imageFiles(null)).toEqual([])
    expect(imageFiles({ length: 1, 0: file('image/png') })).toEqual([file('image/png')])
  })

  it('takes up to four photos per dump and says how many were left out', () => {
    expect(MAX_PHOTOS).toBe(4)
    expect(addPhotos(['a'], ['b', 'c'])).toEqual({ photos: ['a', 'b', 'c'], dropped: 0 })
    expect(addPhotos(['a', 'b', 'c'], ['d', 'e', 'f'])).toEqual({ photos: ['a', 'b', 'c', 'd'], dropped: 2 })
    expect(addPhotos(['a', 'b', 'c', 'd'], ['e'])).toEqual({ photos: ['a', 'b', 'c', 'd'], dropped: 1 })
    expect(addPhotos([], [])).toEqual({ photos: [], dropped: 0 })
    expect(tooManyNotice(0)).toBeNull()
    expect(tooManyNotice(1)).toBe('Up to 4 photos per dump, so 1 was left out.')
    expect(tooManyNotice(2)).toBe('Up to 4 photos per dump, so 2 were left out.')
    expect(photoCountLabel(1)).toBe('1 photo')
    expect(photoCountLabel(3)).toBe('3 photos')
  })
})

describe('photo dumps are read like any other dump', () => {
  const photo = (over: Partial<CaptureRow> = {}): CaptureRow => ({
    id: 'c',
    user_id: 'u',
    client_id: null,
    source: 'photo',
    raw_text: null,
    url: null,
    audio_path: null,
    image_paths: ['u/c-1.jpg'],
    transcript: null,
    summary: null,
    status: 'queued',
    error: null,
    created_at: '2026-12-12T12:00:00.000Z',
    updated_at: '2026-12-12T12:00:00.000Z',
    processed_at: null,
    ...over,
  })

  it('sends a photo dump to be read, with or without words typed alongside', () => {
    expect(isPhotoDump(photo())).toBe(true)
    expect(isAudioOnly(photo())).toBe(false)
    expect(captureState(photo(), false, 0)).toEqual({ label: 'Waiting to be read', tone: 'waiting', canRetry: true })
    expect(captureState(photo({ raw_text: 'shopping list' }), false, 0).label).toBe('Waiting to be read')
    expect(captureState(photo(), true, 0)).toEqual({ label: 'Reading…', tone: 'busy', canRetry: false })
    expect(captureState(photo({ status: 'sorting' }), false, 0, new Date('2026-12-12T12:00:30.000Z')).label).toBe('Reading…')
    expect(captureState(photo({ status: 'failed', error: 'x' }), false, 0)).toEqual({
      label: "Couldn't read this one",
      tone: 'failed',
      canRetry: true,
    })
    expect(captureState(photo({ status: 'done', transcript: 'Buy milk' }), false, 2).label).toBe('Sorted · 2 items')
  })

  it('offers Read now for a photo dump that is waiting, such as one saved before photos could be read', () => {
    expect(retryLabel(photo())).toBe('Read now')
    expect(retryLabel(photo({ status: 'failed' }))).toBe('Try again')
    expect(retryLabel({ ...photo(), source: 'text', raw_text: 'x', image_paths: null })).toBe('Sort now')
  })

  it('needs photos to count as a photo dump, and copes with an old cached row', () => {
    expect(isPhotoDump(photo({ image_paths: [] }))).toBe(false)
    expect(isPhotoDump(photo({ image_paths: null }))).toBe(false)
    const { image_paths: _, ...old } = photo()
    expect(isPhotoDump(old as CaptureRow)).toBe(false)
    expect(captureState({ ...photo(), source: 'text', raw_text: 'x', image_paths: null }, false, 0).label).toBe(
      'Waiting to be sorted',
    )
  })
})
