import { BookOpen, Briefcase, CircleUser, Inbox, Layers, LogOut, Settings, Sun } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Auth, NewPassword } from './components/Auth.tsx'
import { lastUser, setLastUser } from './lib/cache.ts'
import { CAPTURE_EVENT } from './lib/desktop.ts'
import { closeUser, connect, openUser, useAppState, type SyncState } from './lib/store.ts'
import { supabase } from './lib/supabase.ts'
import { dismissToast, showToast, useToasts } from './lib/toast.ts'
import { CategoriesView } from './views/CategoriesView.tsx'
import { DumpsView } from './views/DumpsView.tsx'
import { IdeasView } from './views/IdeasView.tsx'
import { JobsView } from './views/JobsView.tsx'
import { NowView } from './views/NowView.tsx'
import { ReadingView } from './views/ReadingView.tsx'
import { SettingsView } from './views/SettingsView.tsx'

type AuthState =
  | { status: 'loading' }
  | { status: 'out' }
  | { status: 'in'; userId: string; email: string }

export function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })
  const [recovering, setRecovering] = useState(false)
  // Whoever was signed in last on this device: their cached data shows while sign-in is checked.
  const [cachedUser] = useState(lastUser)

  useEffect(() => {
    if (cachedUser) openUser(cachedUser)
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      const user = session?.user
      setAuth(user ? { status: 'in', userId: user.id, email: user.email ?? '' } : { status: 'out' })
    })
    return () => data.subscription.unsubscribe()
  }, [cachedUser])

  const userId = auth.status === 'in' ? auth.userId : null
  useEffect(() => {
    if (userId) {
      openUser(userId)
      connect()
      setLastUser(userId)
    } else if (auth.status === 'out') {
      // Signed out: forget this device's copy too.
      setLastUser(null)
      void closeUser(true)
    }
  }, [userId, auth.status])

  if (auth.status === 'out') return <Auth />
  if (auth.status === 'in' && recovering) {
    return (
      <NewPassword
        onDone={() => {
          setRecovering(false)
          showToast('Password updated.')
        }}
      />
    )
  }
  if (auth.status === 'loading' && !cachedUser) return <div className="splash" aria-busy="true" />
  return <Shell email={auth.status === 'in' ? auth.email : ''} />
}

// ---------------------------------------------------------------------------

type View = 'now' | 'categories' | 'ideas' | 'reading' | 'jobs' | 'dumps' | 'settings'

function parseHash(hash: string): { view: View; sub: string | null } {
  const [view, sub] = hash.replace(/^#\/?/, '').split('/')
  if (view === 'categories' || view === 'reading') return { view, sub: sub ? decodeURIComponent(sub) : null }
  if (view === 'ideas' || view === 'jobs' || view === 'dumps' || view === 'settings') return { view, sub: null }
  return { view: 'now', sub: null }
}

function useHash(): string {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

function Shell({ email }: { email: string }) {
  const { items, categories, setupError, sync } = useAppState()
  const { view, sub } = parseHash(useHash())
  useEffect(() => {
    // Block body on purpose: newer browsers return a Promise from scrollTo, and an
    // effect must not return anything but a clean-up function.
    window.scrollTo(0, 0)
  }, [view])

  useEffect(() => {
    const onCapture = () => {
      window.location.hash = '#now'
    }
    window.addEventListener(CAPTURE_EVENT, onCapture)
    return () => window.removeEventListener(CAPTURE_EVENT, onCapture)
  }, [])

  const unreviewed = items.filter((i) => !i.reviewed).length
  const suggested = categories.filter((c) => c.status === 'suggested').length

  return (
    <div className={view === 'jobs' || view === 'ideas' ? 'app wide' : 'app'}>
      <header className="top">
        <a className="brand" href="#now">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={28} height={28} />
          <span>Kuteos</span>
        </a>
        <nav className="tabs" aria-label="Views">
          <Tab href="#now" active={view === 'now'} icon={<Sun size={20} />} label="Now" badge={unreviewed} />
          <Tab
            href="#categories"
            active={view === 'categories' || view === 'ideas'}
            icon={<Layers size={20} />}
            label="Categories"
            badge={suggested}
          />
          <Tab href="#reading" active={view === 'reading'} icon={<BookOpen size={20} />} label="Reading" />
          <Tab href="#jobs" active={view === 'jobs'} icon={<Briefcase size={20} />} label="Jobs" />
          <Tab href="#dumps" active={view === 'dumps'} icon={<Inbox size={20} />} label="Dumps" />
        </nav>
        <Account email={email} sync={sync} />
      </header>

      <main className="content">
        {setupError ? (
          <div className="notice" role="alert">
            <h2>Almost there</h2>
            <p>{setupError}</p>
          </div>
        ) : view === 'categories' ? (
          <CategoriesView
            selected={sub}
            onSelect={(key) => window.location.replace(`#categories/${encodeURIComponent(key)}`)}
          />
        ) : view === 'ideas' ? (
          <IdeasView />
        ) : view === 'reading' ? (
          <ReadingView selected={sub} onSelect={(status) => window.location.replace(`#reading/${status}`)} />
        ) : view === 'jobs' ? (
          <JobsView />
        ) : view === 'dumps' ? (
          <DumpsView />
        ) : view === 'settings' ? (
          <SettingsView />
        ) : (
          <NowView />
        )}
      </main>
      <Toasts />
    </div>
  )
}

function Tab({
  href,
  active,
  icon,
  label,
  badge,
}: {
  href: string
  active: boolean
  icon: ReactNode
  label: string
  badge?: number
}) {
  return (
    <a className="tab" href={href} aria-current={active ? 'page' : undefined}>
      <span className="tab-icon">
        {icon}
        {badge ? <span className="badge" aria-label={`${badge} new`}>{badge}</span> : null}
      </span>
      <span className="tab-label">{label}</span>
    </a>
  )
}

const SYNC_TEXT: Record<SyncState, string> = {
  idle: 'Starting…',
  connecting: 'Connecting…',
  live: 'Synced live across your devices',
  offline: 'Offline: showing the copy saved on this device',
}

function Account({ email, sync }: { email: string; sync: SyncState }) {
  const ref = useRef<HTMLDetailsElement>(null)

  // A <details> only closes from its own button: also close it on a click or tap
  // anywhere else, and on Escape (focus goes back to the button).
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const el = ref.current
      if (el?.open && !el.contains(e.target as Node)) el.open = false
    }
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current
      if (e.key !== 'Escape' || !el?.open) return
      el.open = false
      el.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <details className="account" ref={ref}>
      <summary aria-label="Account">
        <CircleUser size={22} strokeWidth={1.7} />
        <span className={`sync-dot sync-${sync}`} title={SYNC_TEXT[sync]} />
      </summary>
      <div className="menu">
        {email && <p className="menu-email">{email}</p>}
        <p className="muted small">{SYNC_TEXT[sync]}</p>
        <a
          className="ghost"
          href="#settings"
          onClick={() => {
            if (ref.current) ref.current.open = false
          }}
        >
          <Settings size={16} />
          Settings
        </a>
        <button
          type="button"
          className="ghost"
          onClick={() => void supabase.auth.signOut({ scope: 'local' })}
        >
          <LogOut size={16} />
          Sign out
        </button>
      </div>
    </details>
  )
}

function Toasts() {
  const toasts = useToasts()
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                t.action?.run()
                dismissToast(t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
