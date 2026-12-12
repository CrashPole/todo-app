// Quick Capture sheet opened from the header "+" button (and desktop capture shortcut).
// Keeps Today uncluttered while putting text, voice, link and photo capture one tap away everywhere.
import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { showToast } from '../lib/toast.ts'
import { DumpBox } from './DumpBox.tsx'

export function DumpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const prevFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // Let an open webcam dialog or photo menu handle Escape first.
      if (document.querySelector('dialog[open]') || document.querySelector('.dump-dialog .photo-menu')) return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      prevFocusRef.current?.focus()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="search-backdrop dump-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="dump-dialog" role="dialog" aria-modal="true" aria-labelledby="dump-modal-title">
        <div className="dump-dialog-head">
          <h2 id="dump-modal-title">New dump</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <DumpBox
          autoFocus
          onSubmitted={({ queued }) => {
            onClose()
            showToast(
              queued
                ? "Saved on this device. It'll sort when you're back online."
                : 'Dump saved — sorting now.',
              { label: 'View To do', run: () => (window.location.hash = '#now') },
            )
          }}
        />
      </div>
    </div>
  )
}
