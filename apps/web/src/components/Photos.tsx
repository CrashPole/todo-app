// Signed-URL photo thumbnails, full-size lightbox viewer, and desktop webcam capture.
import { Camera, ChevronLeft, ChevronRight, ImagePlus, RotateCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cameraNotice, captureVideoFrame, photoCountLabel } from '../lib/photo.ts'
import { forgetPhotoUrls, photoUrls } from '../lib/store.ts'

/** Full-size photo viewer. Uses the browser's top-layer dialog so it sits above nav and headers. */
function PhotoLightbox({
  paths,
  urls,
  index,
  onSelect,
  onClose,
}: {
  paths: readonly string[]
  urls: Record<string, string>
  index: number
  onSelect: (index: number) => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const total = paths.length
  const current = Math.min(Math.max(0, index), total - 1)
  const src = urls[paths[current]]

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  useEffect(() => {
    if (total <= 1) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        onSelect((current - 1 + total) % total)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        onSelect((current + 1) % total)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current, total, onSelect])

  return (
    <dialog
      ref={dialogRef}
      className="photo-lightbox"
      aria-label={total > 1 ? `Photo ${current + 1} of ${total}` : 'Full-size photo'}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose()
      }}
    >
      <div className="photo-lightbox-bar">
        <span className="photo-lightbox-count">
          {total > 1 ? `Page ${current + 1} of ${total}` : 'Photo'}
        </span>
        <button type="button" className="icon-button photo-lightbox-close" onClick={onClose} aria-label="Close photo">
          <X size={20} />
        </button>
      </div>
      <div className="photo-lightbox-stage">
        {total > 1 ? (
          <button
            type="button"
            className="photo-lightbox-nav"
            onClick={() => onSelect((current - 1 + total) % total)}
            aria-label="Previous photo"
          >
            <ChevronLeft size={22} />
          </button>
        ) : null}
        {src ? (
          <img
            className="photo-lightbox-img"
            src={src}
            alt={total > 1 ? `Paper note, page ${current + 1} of ${total}` : 'Paper note'}
          />
        ) : null}
        {total > 1 ? (
          <button
            type="button"
            className="photo-lightbox-nav"
            onClick={() => onSelect((current + 1) % total)}
            aria-label="Next photo"
          >
            <ChevronRight size={22} />
          </button>
        ) : null}
      </div>
    </dialog>
  )
}

/**
 * Displays signed-URL thumbnails for a photo dump and opens any photo full size on tap.
 * Loads signed URLs lazily once near the viewport so a long Dumps history stays quiet.
 */
export function PhotoGallery({
  paths,
  layout = 'card',
}: {
  paths: readonly string[]
  layout?: 'tray' | 'card'
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const key = paths.join('\0')
  const [visible, setVisible] = useState(layout === 'tray' || typeof IntersectionObserver === 'undefined')
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [attempt, setAttempt] = useState(0)
  const [openIndex, setOpenIndex] = useState<number | null>(null)

  useEffect(() => {
    if (visible) return
    const el = hostRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '240px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible || !paths.length) return
    let cancelled = false
    setStatus('loading')
    void photoUrls(paths).then(
      (signed) => {
        if (cancelled) return
        setUrls(signed)
        setStatus('ready')
      },
      (error) => {
        if (cancelled) return
        console.warn('Kuteos: could not load photos', error)
        setStatus('error')
      },
    )
    return () => {
      cancelled = true
    }
  }, [visible, key, attempt])

  if (!paths.length) return null

  const single = paths.length === 1
  const cls = ['photo-gallery', `photo-gallery-${layout}`, single ? 'single' : 'multi'].join(' ')

  function retry() {
    forgetPhotoUrls(paths)
    setAttempt((n) => n + 1)
  }

  return (
    <div ref={hostRef} className={cls}>
      {status === 'error' ? (
        <button type="button" className="ghost small photo-gallery-retry" onClick={retry}>
          <RotateCw size={14} />
          Couldn&apos;t load {photoCountLabel(paths.length)}. Try again
        </button>
      ) : (
        <ul className="photo-gallery-list" aria-label={`Photos (${photoCountLabel(paths.length)})`}>
          {paths.map((path, i) => {
            const src = urls[path]
            const label = paths.length > 1 ? `View photo ${i + 1} of ${paths.length} full size` : 'View photo full size'
            return (
              <li key={path} className={`photo-gallery-item${src ? '' : ' loading'}`}>
                {src ? (
                  <button
                    type="button"
                    className="photo-thumb-btn"
                    onClick={() => setOpenIndex(i)}
                    aria-label={label}
                    title="View full size"
                  >
                    <img
                      src={src}
                      alt={paths.length > 1 ? `Paper note, page ${i + 1}` : 'Paper note'}
                      loading="lazy"
                      onError={() => {
                        forgetPhotoUrls([path])
                        setStatus('error')
                      }}
                    />
                  </button>
                ) : (
                  <span className="photo-thumb-placeholder" aria-hidden="true" />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {openIndex !== null ? (
        <PhotoLightbox
          paths={paths}
          urls={urls}
          index={openIndex}
          onSelect={setOpenIndex}
          onClose={() => setOpenIndex(null)}
        />
      ) : null}
    </div>
  )
}

/**
 * Desktop webcam viewfinder for photographing paper lists without leaving the dump box.
 * Always stops every camera track when closed or unmounted.
 */
export function WebcamDialog({
  remaining,
  onCapture,
  onChooseFile,
  onClose,
}: {
  remaining: number
  onCapture: (blob: Blob) => Promise<void>
  onChooseFile: () => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [state, setState] = useState<'starting' | 'ready' | 'error'>('starting')
  const [notice, setNotice] = useState<string | null>(null)
  const [snapping, setSnapping] = useState(false)
  const [taken, setTaken] = useState(0)

  function stopStream() {
    const stream = streamRef.current
    if (!stream) return
    for (const track of stream.getTracks()) track.stop()
    streamRef.current = null
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    dialog.showModal()
    return () => {
      stopStream()
      if (dialog.open) dialog.close()
    }
  }, [])

  useEffect(() => {
    let active = true
    async function start() {
      const media = navigator.mediaDevices
      if (!media?.getUserMedia) {
        setState('error')
        setNotice(cameraNotice({ name: 'NotFoundError' }))
        return
      }
      try {
        let stream: MediaStream
        try {
          stream = await media.getUserMedia({
            video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
            audio: false,
          })
        } catch {
          stream = await media.getUserMedia({ video: true, audio: false })
        }
        if (!active) {
          for (const track of stream.getTracks()) track.stop()
          return
        }
        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => {})
        }
        setState('ready')
      } catch (err) {
        if (!active) return
        console.warn('Kuteos: could not start webcam', err)
        setState('error')
        setNotice(cameraNotice(err))
      }
    }
    void start()
    return () => {
      active = false
      stopStream()
    }
  }, [])

  async function snap() {
    const video = videoRef.current
    if (!video || snapping || remaining <= 0) return
    setSnapping(true)
    try {
      const blob = await captureVideoFrame(video)
      await onCapture(blob)
      const nextTaken = taken + 1
      setTaken(nextTaken)
      if (remaining - 1 <= 0) {
        stopStream()
        onClose()
      }
    } catch (err) {
      console.warn('Kuteos: could not capture webcam frame', err)
      setNotice("Couldn't take that photo. Try again, or choose a photo file instead.")
    } finally {
      setSnapping(false)
    }
  }

  function close() {
    stopStream()
    onClose()
  }

  function pickFile() {
    stopStream()
    onClose()
    onChooseFile()
  }

  return (
    <dialog
      ref={dialogRef}
      className="webcam-dialog"
      aria-labelledby="webcam-heading"
      onClose={close}
      onClick={(e) => {
        if (e.target === dialogRef.current) close()
      }}
    >
      <div className="webcam-head">
        <h3 id="webcam-heading">Photograph a paper list</h3>
        <button type="button" className="icon-button" onClick={close} aria-label="Close webcam">
          <X size={18} />
        </button>
      </div>
      {state === 'error' ? (
        <div className="webcam-error">
          <p>{notice}</p>
          <div className="webcam-actions">
            <button type="button" className="ghost small" onClick={close}>
              Close
            </button>
            <button type="button" className="primary" onClick={pickFile}>
              <ImagePlus size={16} />
              Choose a photo file
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="webcam-stage">
            <video ref={videoRef} autoPlay playsInline muted />
            {state === 'starting' ? <p className="webcam-status muted small">Starting camera…</p> : null}
          </div>
          {notice ? <p className="form-msg" role="alert">{notice}</p> : null}
          <div className="webcam-actions">
            <span className="muted small">
              {taken > 0
                ? `${photoCountLabel(taken)} added${remaining > 0 ? ` · ${remaining} left` : ''}`
                : 'Hold the page steady in good light'}
            </span>
            <div className="webcam-buttons">
              <button type="button" className="ghost small" onClick={close}>
                {taken > 0 ? 'Done' : 'Cancel'}
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => void snap()}
                disabled={state !== 'ready' || snapping || remaining <= 0}
              >
                <Camera size={16} />
                {snapping ? 'Taking…' : 'Take photo'}
              </button>
            </div>
          </div>
        </>
      )}
    </dialog>
  )
}
