import type { CaptureRow, ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { canReRead, captureState, isAudioOnly, isPhotoDump, reReadPatch, retryLabel } from '../src/lib/logic.ts'
import {
  addPhotos,
  cameraNotice,
  fitSize,
  imageFiles,
  isImage,
  MAX_PHOTOS,
  MAX_SIDE,
  photoCountLabel,
  photoPath,
  photoPaths,
  splitCachedUrls,
  tooManyNotice,
  trayGroups,
  webcamChoice,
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

  it('allows reading a finished photo dump again, and refuses non-photo or in-flight dumps', () => {
    const done = photo({ status: 'done', transcript: 'Buy milk' })
    expect(canReRead(done, false)).toBe(true)
    expect(canReRead(done, true)).toBe(false)
    expect(reReadPatch(done)).toEqual({ status: 'queued', error: null })

    expect(canReRead(photo({ status: 'failed', error: 'err' }), false)).toBe(false)
    expect(reReadPatch(photo({ status: 'failed', error: 'err' }))).toBeNull()
    expect(canReRead(photo({ status: 'queued' }), false)).toBe(false)
    expect(canReRead(photo({ status: 'sorting' }), false)).toBe(false)

    const textDone = photo({ source: 'text', raw_text: 'hi', image_paths: null, status: 'done' })
    expect(canReRead(textDone, false)).toBe(false)
    expect(reReadPatch(textDone)).toBeNull()

    const noImages = photo({ status: 'done', image_paths: [] })
    expect(canReRead(noImages, false)).toBe(false)
    expect(reReadPatch(noImages)).toBeNull()
  })
})

describe('checking tray items against paper photos', () => {
  const cap = (id: string, over: Partial<CaptureRow> = {}): CaptureRow => ({
    id,
    user_id: 'u',
    client_id: null,
    source: 'photo',
    raw_text: null,
    url: null,
    audio_path: null,
    image_paths: [`u/${id}-1.jpg`],
    transcript: 'line 1',
    summary: 'A list',
    status: 'done',
    error: null,
    created_at: '2026-12-12T12:00:00.000Z',
    updated_at: '2026-12-12T12:00:00.000Z',
    processed_at: '2026-12-12T12:00:05.000Z',
    ...over,
  })

  const item = (id: string, captureId: string | null): ItemRow => ({
    id,
    user_id: 'u',
    capture_id: captureId,
    kind: 'task',
    title: `Item ${id}`,
    body: null,
    category_id: null,
    status: 'open',
    due_on: null,
    person: null,
    priority: 'normal',
    data: {},
    reviewed: false,
    pinned: false,
    created_at: '2026-12-12T12:00:05.000Z',
    updated_at: '2026-12-12T12:00:05.000Z',
    done_at: null,
  })

  it('groups items from the same photo dump beside its photos while keeping plain items together', () => {
    const p1 = cap('p1')
    const p2 = cap('p2', { image_paths: ['u/p2-1.jpg', 'u/p2-2.jpg'] })
    const textCap = cap('t1', { source: 'text', raw_text: 'typed', image_paths: null })
    const groups = trayGroups(
      [item('a', 't1'), item('b', 'p1'), item('c', 'p1'), item('d', null), item('e', 'p2'), item('f', 'p1')],
      [p1, p2, textCap],
    )
    expect(groups.map((g) => [g.kind, g.kind === 'photo' ? g.capture.id : null, g.items.map((i) => i.id)])).toEqual([
      ['plain', null, ['a']],
      ['photo', 'p1', ['b', 'c', 'f']],
      ['plain', null, ['d']],
      ['photo', 'p2', ['e']],
    ])
  })

  it('falls back to plain items when a capture is not loaded or has no photos', () => {
    const emptyPhoto = cap('empty', { image_paths: [] })
    const groups = trayGroups([item('a', 'missing'), item('b', 'empty')], [emptyPhoto])
    expect(groups).toEqual([{ kind: 'plain', items: [item('a', 'missing'), item('b', 'empty')] }])
    expect(trayGroups([], [emptyPhoto])).toEqual([])
  })
})

describe('signed photo URL cache', () => {
  it('reuses unexpired URLs and asks only for missing, expired, deduplicated paths', () => {
    const now = 1_000_000
    const cache = new Map([
      ['u/c-1.jpg', { url: 'https://signed/1', expiresAt: now + 60_000 }],
      ['u/c-2.jpg', { url: 'https://signed/old', expiresAt: now - 1 }],
    ])
    expect(splitCachedUrls(['u/c-1.jpg', 'u/c-2.jpg', 'u/c-3.jpg', 'u/c-3.jpg', ''], cache, now)).toEqual({
      urls: { 'u/c-1.jpg': 'https://signed/1' },
      missing: ['u/c-2.jpg', 'u/c-3.jpg'],
    })
  })
})

describe('desktop webcam support', () => {
  it('offers the webcam choice only on desktop when getUserMedia and a camera may be present', () => {
    expect(webcamChoice([{ kind: 'videoinput' }], true, false)).toBe(false)
    expect(webcamChoice([{ kind: 'videoinput' }], false, true)).toBe(false)
    expect(webcamChoice([{ kind: 'videoinput' }, { kind: 'audioinput' }], true, true)).toBe(true)
    expect(webcamChoice([{ kind: 'audioinput' }, { kind: 'audiooutput' }], true, true)).toBe(false)
    // Empty or unavailable device lists still allow trying the webcam (e.g. WKWebView before permission).
    expect(webcamChoice([], true, true)).toBe(true)
    expect(webcamChoice(null, true, true)).toBe(true)
  })

  it('explains camera errors in plain words with a file-picker fallback', () => {
    expect(cameraNotice({ name: 'NotAllowedError' })).toMatch(/not allowed|isn't allowed/i)
    expect(cameraNotice({ name: 'NotFoundError' })).toMatch(/No webcam/i)
    expect(cameraNotice({ name: 'NotReadableError' })).toMatch(/in use by another app/i)
    expect(cameraNotice(new Error('boom'))).toMatch(/Choose a photo file instead/i)
  })
})
