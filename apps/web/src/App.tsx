import { BookOpen, ChartColumn, CircleUser, ListChecks, LogOut, MoonStar, Plus, Search, Settings, Sprout, Sun, Ticket } from 'lucide-react'
import { Component, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { lazyView, preloadWhenIdle } from './lib/lazyView.tsx'
import { Auth, NewPassword } from './components/Auth.tsx'
import { DumpModal } from './components/DumpModal.tsx'
import { SearchModal } from './components/SearchModal.tsx'
import { lastUser, setLastUser } from './lib/cache.ts'
import { CAPTURE_EVENT } from './lib/desktop.ts'
import { searchShortcut } from './lib/keys.ts'
import { keepForDumpBox, SHARE_EVENT, watchNativeShares } from './lib/native.ts'
import { addCapture, closeUser, connect, openUser, useAppState, type SyncState } from './lib/store.ts'
import {
  doHref,
  doSubTab,
  DO_PAGES,
  gratitudeHref,
  GRATITUDE_PAGES,
  parseRoute,
  practiceHref,
  PRACTICE_PAGES,
  readHref,
  READ_PAGES,
  routeKey,
  settingsHref,
  SETTINGS_PAGES,
  showsDumpButton,
  TAB_HREF,
  weekendHref,
  WEEKEND_PAGES,
} from './lib/routes.ts'
import { supabase } from './lib/supabase.ts'
import { dismissToast, showToast, useToasts } from './lib/toast.ts'
import { TodayView } from './views/TodayView.tsx'
import { PullToRefresh } from './components/PullToRefresh.tsx'
import { NewsView } from './components/News.tsx'
import { WeatherView } from './components/Weather.tsx'

// Load every view that isn't the first screen (Today) on demand.
// Workbox still precaches every split chunk in the background so the offline app shell works.
const NowView = lazyView(() => import('./views/NowView.tsx').then((m) => m.NowView))
const CategoriesView = lazyView(() => import('./views/CategoriesView.tsx').then((m) => m.CategoriesView))
const IdeasView = lazyView(() => import('./views/IdeasView.tsx').then((m) => m.IdeasView))
const JobsView = lazyView(() => import('./views/JobsView.tsx').then((m) => m.JobsView))
const DumpsView = lazyView(() => import('./views/DumpsView.tsx').then((m) => m.DumpsView))
const ReadingView = lazyView(() => import('./views/ReadingView.tsx').then((m) => m.ReadingView))
const QuotesView = lazyView(() => import('./views/QuotesView.tsx').then((m) => m.QuotesView))
const PapersView = lazyView(() => import('./views/PapersView.tsx').then((m) => m.PapersView))
const ShelfView = lazyView(() => import('./views/ShelfView.tsx').then((m) => m.ShelfView))
const PracticeView = lazyView(() => import('./views/PracticeView.tsx').then((m) => m.PracticeView))
const MeditateView = lazyView(() => import('./views/MeditateView.tsx').then((m) => m.MeditateView))
const JournalView = lazyView(() => import('./views/JournalView.tsx').then((m) => m.JournalView))
const GymView = lazyView(() => import('./views/GymView.tsx').then((m) => m.GymView))
const WeekendView = lazyView(() => import('./views/WeekendView.tsx').then((m) => m.WeekendView))
const GratitudeView = lazyView(() => import('./views/GratitudeView.tsx').then((m) => m.GratitudeView))
const NumbersView = lazyView(() => import('./views/NumbersView.tsx').then((m) => m.NumbersView))
const SettingsView = lazyView(() => import('./views/SettingsView.tsx').then((m) => m.SettingsView))

/** Every page, loaded ahead while idle so the first open of a tab is instant. */
const VIEWS = [NowView, CategoriesView, IdeasView, JobsView, DumpsView, ReadingView, QuotesView, PapersView, ShelfView, PracticeView, MeditateView, GymView, JournalView, WeekendView, GratitudeView, NumbersView, SettingsView]

class ViewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.warn('Kuteos: could not load view', error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="notice" role="alert">
        <h2>Couldn’t load this view</h2>
        <p>Check your connection or reload to get the latest version of Kuteos.</p>
        <p>
          <button type="button" className="primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </p>
      </div>
    )
  }
}

type AuthState =
  | { status: 'loading' }
  | { status: 'out' }
  | { status: 'in'; userId: string; email: string }

export function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' })
  const [recovering, setRecovering] = useState(false)
  // Whoever was signed in last on this device: their cached data shows while sign-in is checked.
  const [cachedUser] = useState(lastUser)

  useEffect(() => preloadWhenIdle(VIEWS), [])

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

  useEffect(() => {
    // The iPhone app: what was shared into Kuteos is saved and sorted into Read.
    if (!userId) return
    return watchNativeShares(
      {
        save: (text) => addCapture(text, { shared: true }),
        keep: (text) => {
          // Into the dump box: one that is open takes it now, else the new-dump sheet opens with it.
          keepForDumpBox(text, sessionStorage)
          window.dispatchEvent(new Event(SHARE_EVENT))
          window.dispatchEvent(new Event(CAPTURE_EVENT))
        },
      },
      (text, inRead) =>
        showToast(text, inRead ? { label: 'Open Read', run: () => (window.location.hash = '#reading') } : undefined),
    )
  }, [userId])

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

function useHash(): string {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

const DO_LABELS: Record<(typeof DO_PAGES)[number], string> = {
  now: 'To do',
  categories: 'Categories',
  jobs: 'Jobs',
  dumps: 'Dumps',
}

const READ_LABELS: Record<(typeof READ_PAGES)[number], string> = {
  reading: 'Articles',
  quotes: 'Quotes',
  news: 'News',
  papers: 'Papers',
  shelf: 'Shelf',
}

const PRACTICE_LABELS: Record<(typeof PRACTICE_PAGES)[number], string> = {
  meditate: 'Meditate',
  gym: 'Gym',
  journal: 'Journal',
  habits: 'Habits',
}

const WEEKEND_LABELS: Record<(typeof WEEKEND_PAGES)[number], string> = {
  overview: 'Overview',
  parties: 'Parties',
  culture: 'Culture',
}

/** The Gratitude tab is in Turkish. */
const GRATITUDE_LABELS: Record<(typeof GRATITUDE_PAGES)[number], string> = {
  vakitler: 'Vakitler',
  kible: 'Kıble',
  'dini-gunler': 'Dini Günler',
  kaza: 'Kaza',
}

const SETTINGS_LABELS: Record<(typeof SETTINGS_PAGES)[number], string> = {
  settings: 'Settings',
  numbers: 'Numbers',
}

function Shell({ email }: { email: string }) {
  const { items, categories, setupError, sync } = useAppState()
  const [searchOpen, setSearchOpen] = useState(false)
  const [dumpOpen, setDumpOpen] = useState(false)
  const route = parseRoute(useHash())
  const key = routeKey(route)
  useEffect(() => {
    // Block body on purpose: newer browsers return a Promise from scrollTo, and an
    // effect must not return anything but a clean-up function.
    window.scrollTo(0, 0)
  }, [key])

  useEffect(() => {
    const onCapture = () => {
      setSearchOpen(false)
      setDumpOpen(true)
    }
    window.addEventListener(CAPTURE_EVENT, onCapture)
    return () => window.removeEventListener(CAPTURE_EVENT, onCapture)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setDumpOpen(false)
        setSearchOpen((v) => !v)
        return
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = e.target as HTMLElement | null
        const typing =
          el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable)
        if (!typing) {
          e.preventDefault()
          setDumpOpen(false)
          setSearchOpen(true)
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const unreviewed = items.filter((i) => !i.reviewed).length
  const suggested = categories.filter((c) => c.status === 'suggested').length
  const wide = route.tab === 'do' && (route.page === 'jobs' || route.page === 'ideas')
  const medium = route.tab === null && route.page === 'numbers'
  const appClass = wide ? 'app wide' : medium ? 'app medium' : 'app'

  return (
    <div className={appClass}>
      <header className="top">
        <a className="brand" href="#today">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width={28} height={28} />
          <span>Kuteos</span>
        </a>
        <nav className="tabs" aria-label="Tabs">
          <Tab href={TAB_HREF.today} active={route.tab === 'today'} icon={<Sun size={20} />} label="Today" />
          <Tab
            href={TAB_HREF.do}
            active={route.tab === 'do'}
            icon={<ListChecks size={20} />}
            label="Do"
            badge={unreviewed}
          />
          <Tab href={TAB_HREF.read} active={route.tab === 'read'} icon={<BookOpen size={20} />} label="Read" />
          <Tab
            href={TAB_HREF.practice}
            active={route.tab === 'practice'}
            icon={<Sprout size={20} />}
            label="Practice"
          />
          <Tab
            href={TAB_HREF.weekend}
            active={route.tab === 'weekend'}
            icon={<Ticket size={20} />}
            label="Weekend"
          />
        </nav>
        <div className="top-actions">
          <button
            type="button"
            className="search-btn"
            aria-label={`Search (${searchShortcut()})`}
            title={`Search (${searchShortcut()})`}
            onClick={() => {
              setDumpOpen(false)
              setSearchOpen(true)
            }}
          >
            <Search size={18} strokeWidth={1.8} />
            <kbd className="search-kbd">{searchShortcut()}</kbd>
          </button>
          {/* Gratitude (prayer times, Kıble, Dini Günler, Kaza) sits up here rather than in the tabs. */}
          <a
            className="top-icon-btn"
            href={TAB_HREF.gratitude}
            aria-label="Gratitude"
            title="Gratitude"
            aria-current={route.tab === 'gratitude' ? 'page' : undefined}
          >
            <MoonStar size={18} strokeWidth={1.8} />
          </a>
          <Account email={email} sync={sync} />
        </div>
      </header>

      <main className="content">
        {setupError ? (
          <div className="notice" role="alert">
            <h2>Almost there</h2>
            <p>{setupError}</p>
          </div>
        ) : (
          <ViewBoundary key={key}>
            <Suspense
              fallback={
                <p className="view-loading muted small" role="status" aria-busy="true">
                  Loading…
                </p>
              }
            >
              {route.tab === 'do' ? (
                <>
                  <nav className="subtabs" aria-label="Do">
                    {DO_PAGES.map((page) => (
                      <a
                        key={page}
                        className="subtab"
                        href={doHref(page)}
                        aria-current={doSubTab(route.page) === page ? 'page' : undefined}
                      >
                        {DO_LABELS[page]}
                        {page === 'now' && unreviewed > 0 && <span className="count">{unreviewed}</span>}
                        {page === 'categories' && suggested > 0 && <span className="count">{suggested}</span>}
                      </a>
                    ))}
                  </nav>
                  {route.page === 'categories' ? (
                    <CategoriesView
                      selected={route.sub}
                      onSelect={(k) => window.location.replace(`#categories/${encodeURIComponent(k)}`)}
                    />
                  ) : route.page === 'ideas' ? (
                    <IdeasView />
                  ) : route.page === 'jobs' ? (
                    <JobsView />
                  ) : route.page === 'dumps' ? (
                    <DumpsView />
                  ) : (
                    <NowView />
                  )}
                </>
              ) : route.tab === 'read' ? (
                <>
                  <nav className="subtabs" aria-label="Read">
                    {READ_PAGES.map((page) => (
                      <a
                        key={page}
                        className="subtab"
                        href={readHref(page)}
                        aria-current={route.page === page ? 'page' : undefined}
                      >
                        {READ_LABELS[page]}
                      </a>
                    ))}
                  </nav>
                  {route.page === 'news' ? (
                    <NewsView />
                  ) : route.page === 'papers' ? (
                    <PapersView />
                  ) : route.page === 'quotes' ? (
                    <QuotesView />
                  ) : route.page === 'shelf' ? (
                    <ShelfView />
                  ) : (
                    <ReadingView selected={route.sub} onSelect={(status) => window.location.replace(`#reading/${status}`)} />
                  )}
                </>
              ) : route.tab === 'practice' ? (
                <>
                  <nav className="subtabs" aria-label="Practice">
                    {PRACTICE_PAGES.map((page) => (
                      <a
                        key={page}
                        className="subtab"
                        href={practiceHref(page)}
                        aria-current={route.page === page ? 'page' : undefined}
                      >
                        {PRACTICE_LABELS[page]}
                      </a>
                    ))}
                  </nav>
                  {route.page === 'meditate' ? (
                    <MeditateView />
                  ) : route.page === 'gym' ? (
                    <GymView />
                  ) : route.page === 'journal' ? (
                    <JournalView />
                  ) : (
                    <PracticeView />
                  )}
                </>
              ) : route.tab === 'weekend' ? (
                <>
                  <nav className="subtabs" aria-label="Weekend">
                    {WEEKEND_PAGES.map((page) => (
                      <a
                        key={page}
                        className="subtab"
                        href={weekendHref(page)}
                        aria-current={route.page === page ? 'page' : undefined}
                      >
                        {WEEKEND_LABELS[page]}
                      </a>
                    ))}
                  </nav>
                  <WeekendView page={route.page} />
                </>
              ) : route.tab === 'gratitude' ? (
                <>
                  <nav className="subtabs" aria-label="Gratitude" lang="tr">
                    {GRATITUDE_PAGES.map((page) => (
                      <a
                        key={page}
                        className="subtab"
                        href={gratitudeHref(page)}
                        aria-current={route.page === page ? 'page' : undefined}
                      >
                        {GRATITUDE_LABELS[page]}
                      </a>
                    ))}
                  </nav>
                  <GratitudeView page={route.page} />
                </>
              ) : route.tab === 'today' && 'page' in route ? (
                <WeatherView />
              ) : route.tab === null ? (
                <>
                  <nav className="subtabs" aria-label="Settings">
                    {SETTINGS_PAGES.map((page) => (
                      <a
                        key={page}
                        className="subtab"
                        href={settingsHref(page)}
                        aria-current={route.page === page ? 'page' : undefined}
                      >
                        {SETTINGS_LABELS[page]}
                      </a>
                    ))}
                  </nav>
                  {route.page === 'numbers' ? <NumbersView /> : <SettingsView />}
                </>
              ) : (
                <TodayView />
              )}
            </Suspense>
          </ViewBoundary>
        )}
      </main>
      {!dumpOpen && !searchOpen && showsDumpButton(route) && (
        <button
          type="button"
          className="dump-fab"
          aria-label="New dump"
          title="New dump"
          onClick={() => {
            setSearchOpen(false)
            setDumpOpen(true)
          }}
        >
          <Plus size={22} strokeWidth={2.2} />
        </button>
      )}
      <DumpModal open={dumpOpen} onClose={() => setDumpOpen(false)} />
      <PullToRefresh />
      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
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
    <a
      className="tab"
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={(e) => {
        if (!active) return
        // Tapping the active tab scrolls smoothly back to the top (iOS muscle memory).
        if (window.scrollY > 0) {
          e.preventDefault()
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }
      }}
    >
      <span className="tab-icon">{icon}</span>
      <span className="tab-label">{label}</span>
      {badge ? (
        <span className="badge" aria-label={`${badge} new`}>
          {badge}
        </span>
      ) : null}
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
        <a
          className="ghost"
          href="#numbers"
          onClick={() => {
            if (ref.current) ref.current.open = false
          }}
        >
          <ChartColumn size={16} />
          Numbers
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
