// The big box: type or say everything on your mind, Cmd/Ctrl+Enter saves it.
// The draft is kept on this device until it is saved, so nothing typed is lost.
// The mic writes what you say into the box live (where the browser can) and keeps
// the audio, shown only as a small tag by the save button; the text can be edited before it is saved.
// The camera adds up to four photos of a paper list (also by pasting or dropping an
// image); each is shrunk on this device, without its EXIF, before it is kept.
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Camera, ImagePlus, Link2, Mic, Square, X } from 'lucide-react'
import { CAPTURE_EVENT, isDesktop } from '../lib/desktop.ts'
import { dumpLink, linkHost } from '../lib/logic.ts'
import { DRAFT_EVENT, draftKey, type DraftChange, loadDraft, saveDraft } from '../lib/draft.ts'
import { isMac } from '../lib/keys.ts'
import { SHARE_EVENT } from '../lib/native.ts'
import { claimShare, mergeShare } from '../lib/share.ts'
import { addCapture, addPhotoCapture, addVoiceCapture, useAppState } from '../lib/store.ts'
import { addPhotos, hasWebcam, imageFiles, MAX_PHOTOS, PHOTO_UNREADABLE, shrinkPhoto, tooManyNotice } from '../lib/photo.ts'
import { WebcamDialog } from './Photos.tsx'
import {
  composeText,
  formatDuration,
  idleVoice,
  joinText,
  micNotice,
  startVoice,
  voiceReducer,
  voiceSupport,
  type Recording,
  type VoiceSession,
} from '../lib/voice.ts'

/** An object URL for a blob, revoked when the blob changes or the component goes. */
function useObjectUrl(blob: Blob | null | undefined): string | null {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob])
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url])
  return url
}

interface Photo {
  id: number
  blob: Blob
}

function PhotoThumb({ photo, n, onRemove }: { photo: Photo; n: number; onRemove: () => void }) {
  const url = useObjectUrl(photo.blob)
  return (
    <li className="photo-thumb">
      {url ? <img src={url} alt={`Photo ${n}`} /> : null}
      <button type="button" className="photo-remove" onClick={onRemove} aria-label={`Remove photo ${n}`} title="Remove">
        <X size={14} />
      </button>
    </li>
  )
}

let lastBoxId = 0

/** The kept-voice tag: takes with words, and takes without, which are written out after saving. */
function keptLabel(takes: number, recording: Recording | null, unheard: number, hasText: boolean): string {
  const parts: string[] = []
  if (recording) {
    parts.push(
      takes > 1
        ? `${takes} takes added · last one ${formatDuration(recording.durationMs)}`
        : `${hasText ? 'Voice note kept' : 'Saved as audio only'} · ${formatDuration(recording.durationMs)}`,
    )
  }
  if (unheard) parts.push(`${unheard === 1 ? '1 take' : `${unheard} takes`} without words, written out after saving`)
  return parts.join(' · ')
}

export function DumpBox({
  autoFocus,
  compact = false,
  onSubmitted,
}: {
  autoFocus?: boolean
  compact?: boolean
  onSubmitted?: (result: { queued: boolean }) => void
}) {
  const userId = useAppState().userId
  const [open, setOpen] = useState(!compact)
  const [text, setText] = useState('')
  // Which account the text in the box belongs to; the draft is only saved once it matches.
  const [owner, setOwner] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  // The box holds a link shared in from another app: it is saved as a `share` dump.
  const fromShare = useRef(false)
  // This box, among others open at once (Today's box and the + window share one draft).
  const boxId = useRef(0)
  if (!boxId.current) boxId.current = ++lastBoxId

  const support = useMemo(voiceSupport, [])
  const [voice, dispatch] = useReducer(voiceReducer, idleVoice)
  const session = useRef<VoiceSession | null>(null)
  const mounted = useRef(true)
  const [recording, setRecording] = useState<Recording | null>(null)
  // Takes that came without words (live text failed): each is saved as its own voice dump, which
  // the server writes out, instead of being dropped when the next take replaces the recording.
  const [unheard, setUnheard] = useState<Recording[]>([])
  // Takes that added words to this dump; a second take keeps the first one's words.
  const [takes, setTakes] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const live = voice.status !== 'idle'

  const [photos, setPhotos] = useState<Photo[]>([])
  const photosRef = useRef<Photo[]>([])
  photosRef.current = photos
  const nextPhotoId = useRef(1)
  // Photos being shrunk right now; they count toward the four.
  const [preparing, setPreparing] = useState(0)
  const preparingRef = useRef(0)
  const [photoNote, setPhotoNote] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [webcamOption, setWebcamOption] = useState(false)
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false)
  const [webcamOpen, setWebcamOpen] = useState(false)
  const photoMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Show this account's draft (and none at all while nobody is known), plus anything
    // shared into Kuteos from another app, after the draft on a new line.
    let draft = ''
    let shared: string | null = null
    try {
      if (userId) {
        draft = loadDraft(localStorage, userId)
        shared = claimShare(sessionStorage)
        if (shared) {
          draft = mergeShare(draft, shared)
          // Saved at once, so the shared text survives a reload before it is sent.
          saveDraft(localStorage, userId, draft)
        }
      }
    } catch {
      // ignore
    }
    if (shared) {
      fromShare.current = true
      setInfo('Shared into the box. Save it when it looks right.')
    }
    setText(draft)
    setPhotos([])
    setOwner(userId)
  }, [userId])
  useEffect(() => {
    // Shared in while the box is open (the iPhone app, coming back to the front).
    if (!userId || owner !== userId) return
    const onShare = () => {
      const shared = claimShare(sessionStorage)
      if (!shared) return
      fromShare.current = true
      setText((draft) => mergeShare(draft, shared))
      setInfo('Shared into the box. Save it when it looks right.')
    }
    window.addEventListener(SHARE_EVENT, onShare)
    return () => window.removeEventListener(SHARE_EVENT, onShare)
  }, [userId, owner])
  /** Saves the draft and tells any other open box, so none keeps showing an old one. */
  const writeDraft = useCallback(
    (draft: string) => {
      if (!userId) return
      try {
        if ((localStorage.getItem(draftKey(userId)) ?? '') === draft) return
        saveDraft(localStorage, userId, draft)
      } catch {
        return
      }
      const detail: DraftChange = { userId, text: draft, from: boxId.current }
      window.dispatchEvent(new CustomEvent(DRAFT_EVENT, { detail }))
    },
    [userId],
  )
  useEffect(() => {
    if (!userId || owner !== userId) return
    writeDraft(text)
  }, [text, userId, owner, writeDraft])
  // Busy with something of its own (a take, a recording, photos, saving): another box's draft waits.
  const holding = useRef(false)
  useEffect(() => {
    if (!userId || owner !== userId) return
    const onDraft = (e: Event) => {
      const change = (e as CustomEvent<DraftChange>).detail
      if (!change || change.userId !== userId || change.from === boxId.current || holding.current) return
      setText(change.text)
    }
    window.addEventListener(DRAFT_EVENT, onDraft)
    return () => window.removeEventListener(DRAFT_EVENT, onDraft)
  }, [userId, owner])
  useEffect(() => {
    // Don't pop the keyboard up on phones; do focus on a computer.
    if (autoFocus && window.matchMedia('(hover: hover) and (pointer: fine)').matches) box.current?.focus()
  }, [autoFocus])
  useEffect(() => {
    const focus = () => box.current?.focus()
    window.addEventListener(CAPTURE_EVENT, focus)
    return () => window.removeEventListener(CAPTURE_EVENT, focus)
  }, [])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      session.current?.cancel()
    }
  }, [])
  useEffect(() => {
    if (!isDesktop) return
    let active = true
    void hasWebcam(true).then((available) => {
      if (active) setWebcamOption(available)
    })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (!photoMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!photoMenuRef.current?.contains(e.target as Node)) setPhotoMenuOpen(false)
    }
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setPhotoMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [photoMenuOpen])
  useEffect(() => {
    if (voice.status !== 'recording') return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [voice.status])

  async function startRecording() {
    if (live || busy) return
    const base = text
    setRecording(null)
    setError(null)
    setNow(Date.now())
    dispatch({ type: 'start', base })
    try {
      const started = await startVoice({
        onSpeech: (finals, interim) => dispatch({ type: 'speech', finals, interim }),
        onLiveTextLost: (notice) => dispatch({ type: 'liveTextLost', notice }),
        onStopped: (clip, transcript) => {
          session.current = null
          if (!mounted.current) return
          const heard = transcript.trim() !== ''
          setText(joinText(base, transcript))
          if (heard || !clip) {
            setRecording(clip)
            if (heard) setTakes((n) => n + 1)
          } else {
            setUnheard((clips) => [...clips, clip])
          }
          dispatch({ type: 'stopped', heard })
        },
      })
      if (!mounted.current) return started.cancel()
      session.current = started
      dispatch({ type: 'started', liveText: started.liveText, notice: started.notice, at: Date.now() })
    } catch (err) {
      console.warn('Kuteos: could not start recording', err)
      dispatch({ type: 'failed', notice: micNotice(err) })
    }
  }

  function stopRecording() {
    dispatch({ type: 'stop' })
    session.current?.stop()
  }

  /** Shrinks and adds picked, pasted or dropped images, up to four per dump. */
  async function takePhotos(files: readonly Blob[]) {
    const images = imageFiles(files)
    if (!images.length) return
    const room = Math.max(0, MAX_PHOTOS - photosRef.current.length - preparingRef.current)
    const taken = images.slice(0, room)
    let note = tooManyNotice(images.length - taken.length)
    setError(null)
    setInfo(null)
    preparingRef.current += taken.length
    setPreparing(preparingRef.current)
    for (const file of taken) {
      try {
        const blob = await shrinkPhoto(file)
        if (!mounted.current) return
        const photo = { id: nextPhotoId.current++, blob }
        setPhotos((current) => addPhotos(current, [photo]).photos)
      } catch (err) {
        console.warn('Kuteos: could not read a photo', err)
        note = PHOTO_UNREADABLE
      } finally {
        preparingRef.current -= 1
        if (mounted.current) setPreparing(preparingRef.current)
      }
    }
    if (mounted.current) setPhotoNote(note)
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const images = imageFiles(e.clipboardData?.files)
    if (!images.length || live || recording) return
    e.preventDefault()
    void takePhotos(images)
  }

  const takesDrop = (e: DragEvent) => !live && !recording && Array.from(e.dataTransfer?.types ?? []).includes('Files')
  function onDragOver(e: DragEvent<HTMLFormElement>) {
    if (!takesDrop(e)) return
    e.preventDefault()
    setDragging(true)
  }
  function onDrop(e: DragEvent<HTMLFormElement>) {
    setDragging(false)
    if (!takesDrop(e)) return
    const images = imageFiles(e.dataTransfer.files)
    if (!images.length) return
    e.preventDefault()
    void takePhotos(images)
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    const dump = text.trim()
    if ((!dump && !recording && !photos.length && !unheard.length) || busy || live || preparing) return
    setBusy(true)
    setError(null)
    setInfo(null)
    // Cleared as Save is pressed, not after the upload: the dump is kept on this device first,
    // and an app closed mid-upload brought the saved dump back as a draft. Put back if it fails.
    writeDraft('')
    try {
      let queued = false
      if (dump || recording || photos.length) {
        const saved = photos.length
          ? await addPhotoCapture(dump, photos.map((p) => p.blob))
          : recording
            ? await addVoiceCapture(dump, recording)
            : await addCapture(dump, { shared: fromShare.current })
        queued = saved.queued
      }
      for (const clip of unheard) {
        const saved = await addVoiceCapture('', clip)
        queued ||= saved.queued
      }
      if (queued) setInfo("Saved on this device. It uploads when you're back online.")
      else if (compact) setOpen(false)
      fromShare.current = false
      setText('')
      setRecording(null)
      setUnheard([])
      setTakes(0)
      setPhotos([])
      setPhotoNote(null)
      dispatch({ type: 'dismiss' })
      onSubmitted?.({ queued })
    } catch (err) {
      console.warn('Kuteos: could not save dump', err)
      writeDraft(text)
      setError("Couldn't save this dump. It's still here; try again when you're back online.")
    } finally {
      setBusy(false)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void submit()
    } else if (e.key === 'Escape' && compact && !text.trim() && !recording && !photos.length && !live) {
      setOpen(false)
    }
  }

  holding.current = live || busy || Boolean(recording) || photos.length > 0 || preparing > 0
  const shown = live ? composeText(voice) : text
  const elapsed = voice.startedAt ? formatDuration(now - voice.startedAt) : '0:00'
  const hasPhotos = photos.length > 0
  const link = useMemo(
    () => (recording || live || hasPhotos ? null : dumpLink(text)),
    [text, recording, live, hasPhotos],
  )
  const photoRoom = MAX_PHOTOS - photos.length - preparing
  const expanded =
    !compact ||
    open ||
    Boolean(text.trim()) ||
    live ||
    Boolean(recording) ||
    hasPhotos ||
    preparing > 0 ||
    Boolean(error) ||
    Boolean(info) ||
    dragging ||
    webcamOpen ||
    photoMenuOpen

  const expandAndFocus = () => {
    setOpen(true)
    window.setTimeout(() => box.current?.focus(), 0)
  }

  const photoButton = (
    <div className="photo-picker-wrap" ref={photoMenuRef}>
      <button
        type="button"
        className="mic"
        onClick={() => {
          if (webcamOption) {
            setOpen(true)
            setPhotoMenuOpen((isOpen) => !isOpen)
          } else {
            picker.current?.click()
          }
        }}
        disabled={busy || live || Boolean(recording) || photoRoom <= 0}
        aria-label="Add a photo of a paper list"
        aria-haspopup={webcamOption ? 'menu' : undefined}
        aria-expanded={webcamOption ? photoMenuOpen : undefined}
        title={photoRoom <= 0 ? `Up to ${MAX_PHOTOS} photos per dump` : 'Add a photo of a paper list'}
      >
        <Camera size={18} />
      </button>
      {webcamOption && photoMenuOpen ? (
        <div className="photo-menu" role="menu" aria-label="Add a photo">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setPhotoMenuOpen(false)
              picker.current?.click()
            }}
          >
            <ImagePlus size={15} aria-hidden="true" />
            <span>Choose photo…</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setPhotoMenuOpen(false)
              setWebcamOpen(true)
            }}
          >
            <Camera size={15} aria-hidden="true" />
            <span>Use webcam</span>
          </button>
        </div>
      ) : null}
    </div>
  )

  const micButton =
    support.record || support.liveText ? (
      live ? (
        <button
          type="button"
          className="mic on"
          onClick={stopRecording}
          disabled={voice.status !== 'recording'}
          aria-label="Stop recording"
          title="Stop recording"
        >
          <Square size={15} fill="currentColor" />
        </button>
      ) : (
        <button
          type="button"
          className="mic"
          onClick={() => {
            setOpen(true)
            void startRecording()
          }}
          disabled={busy || hasPhotos || preparing > 0}
          aria-label="Record a voice dump"
          title="Record a voice dump"
        >
          <Mic size={18} />
        </button>
      )
    ) : null

  return (
    <form
      className={['dump', !expanded ? 'dump-compact' : '', live ? 'recording' : '', dragging ? 'dropping' : '']
        .filter(Boolean)
        .join(' ')}
      onSubmit={submit}
      onDragOver={onDragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <input
        ref={picker}
        type="file"
        accept="image/*"
        capture={isDesktop ? undefined : 'environment'}
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          void takePhotos(files)
        }}
      />
      {!expanded ? (
        <div className="dump-compact-bar">
          <button type="button" className="dump-trigger" onClick={expandAndFocus}>
            What's on your mind? Dump a thought, link or photo…
          </button>
          <div className="dump-actions">
            {photoButton}
            {micButton}
          </div>
        </div>
      ) : (
        <>
          <label htmlFor="dump-text" className="sr-only">
            Brain dump
          </label>
          <textarea
            id="dump-text"
            ref={box}
            value={shown}
            readOnly={live}
            onChange={(e) => {
              setText(e.target.value)
              if (!e.target.value.trim()) fromShare.current = false
              setInfo(null)
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={
              live && voice.liveText
                ? 'Listening… your words appear here.'
                : "What's on your mind? Tasks, ideas, errands, links… dump it all here."
            }
            rows={4}
            enterKeyHint="enter"
          />
          {voice.notice ? (
            <p className="voice-note">
              <span>{voice.notice}</span>
              {!live ? (
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => dispatch({ type: 'dismiss' })}
                  aria-label="Dismiss"
                >
                  <X size={14} />
                </button>
              ) : null}
            </p>
          ) : null}
          {hasPhotos || preparing ? (
            <div className="dump-photos-tray">
              <ul className="photo-thumbs" aria-label="Photos in this dump">
                {photos.map((photo, i) => (
                  <PhotoThumb
                    key={photo.id}
                    photo={photo}
                    n={i + 1}
                    onRemove={() => {
                      setPhotos((current) => current.filter((p) => p.id !== photo.id))
                      setPhotoNote(null)
                    }}
                  />
                ))}
                {Array.from({ length: preparing }, (_, i) => (
                  <li key={`preparing-${i}`} className="photo-thumb preparing" aria-label="Getting the photo ready" />
                ))}
              </ul>
              {!text.trim() && hasPhotos ? (
                <p className="hint">
                  Kuteos will read {photos.length === 1 ? 'this photo' : 'these photos'} and sort what it says.
                </p>
              ) : null}
            </div>
          ) : null}
          {photoNote ? (
            <p className="voice-note">
              <span>{photoNote}</span>
              <button type="button" className="ghost small" onClick={() => setPhotoNote(null)} aria-label="Dismiss">
                <X size={14} />
              </button>
            </p>
          ) : null}
          <div className="dump-foot">
            {live ? (
              <span className="voice-live" role="status">
                <span className="rec-dot" aria-hidden="true" />
                {voice.status === 'starting'
                  ? 'Starting the mic…'
                  : voice.status === 'stopping'
                    ? 'Finishing…'
                    : `Recording ${elapsed}`}
              </span>
            ) : error ? (
              <p className="form-msg" role="alert">
                {error}
              </p>
            ) : info ? (
              <p className="form-msg ok" role="status">
                {info}
              </p>
            ) : recording || unheard.length ? (
              <span className="voice-kept" role="status">
                <Mic size={13} aria-hidden="true" />
                <span>
                  {keptLabel(takes, recording, unheard.length, Boolean(text.trim()))}
                </span>
                <button
                  type="button"
                  className="voice-kept-x"
                  onClick={() => {
                    setRecording(null)
                    setUnheard([])
                    setTakes(0)
                  }}
                  aria-label="Drop the voice note"
                  title="Drop the voice note"
                >
                  <X size={12} />
                </button>
              </span>
            ) : link ? (
              <span className="link-hint" role="status">
                <Link2 size={14} aria-hidden="true" />
                <span>Will read {linkHost(link)}</span>
              </span>
            ) : (
              <span className="hint">{isMac ? '⌘' : 'Ctrl'} + Enter to save</span>
            )}
            <div className="dump-actions">
              {photoButton}
              {micButton}
              <button
                type="submit"
                className="primary"
                disabled={busy || live || preparing > 0 || (!text.trim() && !recording && !hasPhotos && !unheard.length)}
              >
                {busy ? 'Saving…' : link ? 'Save link' : 'Dump it'}
              </button>
            </div>
          </div>
        </>
      )}
      {webcamOpen ? (
        <WebcamDialog
          remaining={photoRoom}
          onCapture={(blob) => takePhotos([blob])}
          onChooseFile={() => picker.current?.click()}
          onClose={() => setWebcamOpen(false)}
        />
      ) : null}
    </form>
  )
}
