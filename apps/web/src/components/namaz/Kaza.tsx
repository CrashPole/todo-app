// Kaza Takibi: the missed prayers still to make up, per prayer, with − and + and "all by 1".
// Synced to the account (kaza_counts), so every device shows the same numbers; a copy is kept
// on the device so the page opens at once and offline.

import { Minus, Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  addDeltas,
  allBy,
  applyDelta,
  deltaTo,
  KAZA_KEYS,
  KAZA_NAMES,
  NO_KAZA,
  readCounts,
  rpcArgs,
  total,
  updatedText,
  type KazaCounts,
  type KazaKey,
} from '../../lib/kaza.ts'
import { useAppState } from '../../lib/store.ts'
import { supabase } from '../../lib/supabase.ts'
import { showToast } from '../../lib/toast.ts'

interface Saved {
  counts: KazaCounts
  at: string | null
}

const keyFor = (userId: string) => `kuteos.kaza.v1:${userId}`

function loadSaved(userId: string | null): Saved | null {
  if (!userId) return null
  try {
    const s = JSON.parse(localStorage.getItem(keyFor(userId)) ?? 'null') as { counts?: unknown; at?: unknown } | null
    return s ? { counts: readCounts(s.counts), at: typeof s.at === 'string' ? s.at : null } : null
  } catch {
    return null
  }
}

function keep(userId: string, saved: Saved) {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(saved))
  } catch {
    // fine: the account has them
  }
}

/** The counts and a way to change them, sending taps together after a short pause. */
function useKaza() {
  const { userId } = useAppState()
  const [saved, setSaved] = useState<Saved | null>(() => loadSaved(userId))
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(saved ? 'ready' : 'loading')
  const pending = useRef<Partial<KazaCounts>>({})
  const timer = useRef<number | null>(null)
  const sending = useRef(false)

  const fetchNow = useCallback(async () => {
    if (!userId || sending.current || Object.keys(pending.current).length) return
    const { data, error } = await supabase.from('kaza_counts').select('*').maybeSingle()
    if (error) {
      setStatus((s) => (s === 'ready' ? s : 'error'))
      return
    }
    if (Object.keys(pending.current).length) return
    const next: Saved = { counts: readCounts(data), at: (data as { updated_at?: string } | null)?.updated_at ?? null }
    setSaved(next)
    keep(userId, next)
    setStatus('ready')
  }, [userId])

  useEffect(() => {
    setSaved(loadSaved(userId))
    void fetchNow()
    const onShow = () => document.visibilityState === 'visible' && void fetchNow()
    document.addEventListener('visibilitychange', onShow)
    window.addEventListener('focus', onShow)
    return () => {
      document.removeEventListener('visibilitychange', onShow)
      window.removeEventListener('focus', onShow)
    }
  }, [userId, fetchNow])

  const flush = useCallback(async () => {
    timer.current = null
    if (!userId || sending.current) return
    const delta = pending.current
    if (!Object.keys(delta).length) return
    pending.current = {}
    sending.current = true
    const { data, error } = await supabase.rpc('kaza_add', rpcArgs(delta))
    sending.current = false
    if (error || !data) {
      showToast('Kaza sayıları kaydedilemedi. Tekrar deneyin.')
      pending.current = {}
      void fetchNow()
      return
    }
    const row = data as Record<string, unknown>
    // Taps made while this was on its way still show, on top of what was stored.
    const next: Saved = { counts: applyDelta(readCounts(row), pending.current), at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString() }
    setSaved(next)
    if (!Object.keys(pending.current).length) keep(userId, next)
    else timer.current = window.setTimeout(() => void flush(), 400)
  }, [userId, fetchNow])

  useEffect(
    () => () => {
      if (timer.current) {
        window.clearTimeout(timer.current)
        void flush()
      }
    },
    [flush],
  )

  const change = (d: Partial<KazaCounts>) => {
    if (!userId) return
    setSaved((s) => ({ counts: applyDelta(s?.counts ?? NO_KAZA, d), at: new Date().toISOString() }))
    setStatus('ready')
    pending.current = addDeltas(pending.current, d)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), 600)
  }

  return { counts: saved?.counts ?? NO_KAZA, at: saved?.at ?? null, status, change, retry: fetchNow }
}

export function Kaza() {
  const { counts, at, status, change, retry } = useKaza()
  const sum = total(counts)

  if (status === 'loading') {
    return (
      <div className="namaz-page kaza">
        <p className="muted" role="status">
          Yükleniyor…
        </p>
      </div>
    )
  }
  if (status === 'error') {
    return (
      <div className="namaz-page kaza">
        <div className="namaz-card namaz-wait" role="status">
          <p>Kaza sayıları yüklenemedi.</p>
          <button type="button" className="keep" onClick={() => void retry()}>
            Tekrar dene
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="namaz-page kaza">
      <section className="namaz-card kaza-total" aria-live="polite">
        <p className="kaza-total-label">Toplam Kalan</p>
        <p className="kaza-total-value">{sum.toLocaleString('tr-TR')}</p>
        {at && <p className="kaza-updated">Son güncelleme: {updatedText(at)}</p>}
      </section>

      <section className="namaz-card kaza-list" aria-labelledby="kaza-title">
        <h1 id="kaza-title" className="kaza-title">
          Kaza Takibi
        </h1>
        <ul>
          {KAZA_KEYS.map((key) => (
            <KazaRow key={key} name={KAZA_NAMES[key]} value={counts[key]} onChange={(d) => change(d)} keyName={key} counts={counts} />
          ))}
        </ul>
      </section>

      <section className="namaz-card kaza-all">
        <button type="button" className="kaza-all-btn" onClick={() => change(allBy(-1))} disabled={sum === 0}>
          Tümünü 1 Azalt
        </button>
        <button type="button" className="kaza-all-btn" onClick={() => change(allBy(1))}>
          Tümünü 1 Artır
        </button>
      </section>

      <p className="namaz-source muted small">
        Sayıya dokunup yazarak da değiştirebilirsiniz. Sayılar hesabınızda saklanır, cihazlarınızda aynı görünür.
      </p>
    </div>
  )
}

function KazaRow({
  name,
  value,
  keyName,
  counts,
  onChange,
}: {
  name: string
  value: number
  keyName: KazaKey
  counts: KazaCounts
  onChange: (d: Partial<KazaCounts>) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false
      setDraft(null)
      return
    }
    if (draft === null) return
    const d = deltaTo(counts, keyName, draft)
    setDraft(null)
    if (d && Object.keys(d).length) onChange(d)
  }
  return (
    <li className="kaza-row">
      <span className="kaza-name">{name}</span>
      <input
        className="kaza-count"
        inputMode="numeric"
        aria-label={`${name} kaza sayısı`}
        value={draft ?? String(value)}
        onFocus={(e) => {
          setDraft(String(value))
          e.currentTarget.select()
        }}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            cancelled.current = true
            e.currentTarget.blur()
          }
        }}
      />
      <button type="button" className="kaza-step" aria-label={`${name} bir azalt`} onClick={() => onChange({ [keyName]: -1 })} disabled={value === 0}>
        <Minus size={18} />
      </button>
      <button type="button" className="kaza-step" aria-label={`${name} bir artır`} onClick={() => onChange({ [keyName]: 1 })}>
        <Plus size={18} />
      </button>
    </li>
  )
}
