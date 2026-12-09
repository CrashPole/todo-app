// The big box: type everything on your mind, Cmd/Ctrl+Enter saves it.
// The draft is kept on this device until it is saved, so nothing typed is lost.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { addCapture } from '../lib/store.ts'

const DRAFT_KEY = 'kuteos.draft'

const readDraft = () => {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? ''
  } catch {
    return ''
  }
}

const writeDraft = (text: string) => {
  try {
    if (text) localStorage.setItem(DRAFT_KEY, text)
    else localStorage.removeItem(DRAFT_KEY)
  } catch {
    // ignore
  }
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

export function DumpBox({ autoFocus }: { autoFocus?: boolean }) {
  const [text, setText] = useState(readDraft)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    writeDraft(text)
  }, [text])
  useEffect(() => {
    // Don't pop the keyboard up on phones; do focus on a computer.
    if (autoFocus && window.matchMedia('(hover: hover) and (pointer: fine)').matches) box.current?.focus()
  }, [autoFocus])

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    const dump = text.trim()
    if (!dump || busy) return
    setBusy(true)
    setError(null)
    try {
      await addCapture(dump)
      setText('')
    } catch (err) {
      console.warn('Kuteos: could not save dump', err)
      setError("Couldn't save this dump. It's still here; try again when you're back online.")
    } finally {
      setBusy(false)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void submit()
    }
  }

  return (
    <form className="dump" onSubmit={submit}>
      <label htmlFor="dump-text" className="sr-only">
        Brain dump
      </label>
      <textarea
        id="dump-text"
        ref={box}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="What's on your mind? Tasks, ideas, errands, links… dump it all here."
        rows={4}
        enterKeyHint="enter"
      />
      <div className="dump-foot">
        {error ? (
          <p className="form-msg" role="alert">
            {error}
          </p>
        ) : (
          <span className="hint">{isMac ? '⌘' : 'Ctrl'} + Enter to save</span>
        )}
        <button type="submit" className="primary" disabled={busy || !text.trim()}>
          {busy ? 'Saving…' : 'Dump it'}
        </button>
      </div>
    </form>
  )
}
