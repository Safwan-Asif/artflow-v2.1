import { directoryFor, type RecordData, type Start } from './libraryData'
import {
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useEffect,
  useMemo,
  useState,
  useRef,
  type ReactNode,
} from 'react'
import { createRoot } from 'react-dom/client'
import { motion, MotionConfig } from 'motion/react'
import {
  FlaskConical,
  Search,
  Bell,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './emerald.css'
import './signature.css'
import { lazy, Suspense } from 'react'
import { Brief } from './Brief'
import { SidebarRail } from './SidebarRail'
import {
  categories,
  stage,
  type Project,
  type User,
  type Command,
} from './domain'
import {
  categoryScope,
  boardResults,
  date,
  searchable,
  setDateFormat,
  type Filter,
  type Query,
} from './metrics'
import { icons, Empty, Modal } from './ui'
import { LivingSankey, Trend, Workload } from './Charts'
import { Inspector } from './Inspector'
import { Board, type Open } from './Board'
import { NewWorkflowPage } from './NewWorkflowPage'
import {
  AvatarMenu,
  SettingsDialog,
  SignedOutScreen,
} from './AccountControls'
import {
  defaultPreferencesFor,
  type AccountIdentity,
  type AccountPayload,
  type AccountPreferences,
  type IntegrationEntry,
  type SettingsSection,
  type SyncStatus,
  type ThemePref,
} from './account'
const Analytics = lazy(() => import('./Analytics'))
const ActivityPage = lazy(() => import('./ActivityPage'))
const Library = lazy(() => import('./Library'))
type Data = {
  library: RecordData[]
  libraryDemo: boolean
  projects: Project[]
  user: User
  now: number
  logo: boolean
}
const getDemoRole = () => sessionStorage.getItem('demoRole') || 'Admin'
const buildHeaders = () => ({ 'X-Demo-Role': getDemoRole(), 'X-Artflow': '1' })
const read = () => Object.fromEntries(new URLSearchParams(location.search))
function Brand({ logo }: { logo: boolean }) {
  return (
    <div className="brand">
      {logo ? (
        <img src="/qfi.png" alt="Qatar Foods Industries" />
      ) : (
        <div className="corporate">
          <span lang="ar" dir="rtl">
            الشركة القطرية للصناعات الغذائية
          </span>
          <strong>QATAR FOODS</strong>
          <b>INDUSTRIES</b>
        </div>
      )}{' '}
      <div className="wordmark">ARTFLOW</div>
    </div>
  )
}
function spotlightRank(p: Project, query: string): number {
  const q = query.toLowerCase()
  const title = p.title.toLowerCase()
  if (title.startsWith(q)) return 100
  const titleWords = title.split(/[^a-z0-9]+/i)
  if (titleWords.some((w) => w.startsWith(q))) return 85
  if (p.sku && p.sku.toLowerCase().startsWith(q)) return 75
  if (p.brand && p.brand.toLowerCase().startsWith(q)) return 65
  if (p.category && p.category.toLowerCase().startsWith(q)) return 55
  if (title.includes(q)) return 45
  return 10
}
function Palette({
  projects,
  open,
  close,
}: {
  projects: Project[]
  open: Open
  close: () => void
}) {
  const [term, set] = useState(''),
    [index, focus] = useState(0)
  const trimmed = term.trim()
  const rows = trimmed
    ? projects
        .filter((p) => searchable(p, trimmed))
        .sort((a, b) => {
          const rank = spotlightRank(b, trimmed) - spotlightRank(a, trimmed)
          if (rank !== 0) return rank
          return Number(!!a.closed) - Number(!!b.closed)
        })
        .slice(0, 50)
    : []
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])
  return (
    <Modal title="Spotlight" close={close} variant="spotlight">
      <div
        className="spotlight-bar"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            close()
            return
          }
          if (!rows.length) return
          if (e.key === 'Enter' && rows[index]) {
            e.preventDefault()
            open(rows[index], true)
          }
          if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            focus(
              (index + (e.key === 'ArrowUp' ? -1 : 1) + rows.length) %
                rows.length,
            )
          }
        }}
      >
        <div className="spotlight-field">
          <Search size={17} className="spotlight-icon" />
          <input
            data-focus
            placeholder="Spotlight Search"
            value={term}
            onChange={(e) => {
              set(e.target.value)
              focus(0)
            }}
          />
          <button
            type="button"
            className="spotlight-action-box"
            title={term ? 'Clear search' : 'Close (Esc)'}
            aria-label={term ? 'Clear search' : 'Close'}
            onClick={() => {
              if (term) {
                set('')
                focus(0)
              } else {
                close()
              }
            }}
          >
            {term ? <X size={12} strokeWidth={2.4} /> : <span>esc</span>}
          </button>
        </div>
        {trimmed && rows.length > 0 && (
          <div ref={ref} className="spotlight-list">
            {rows.map((p, i) => (
              <button
                key={p.id}
                type="button"
                className={i === index ? 'selected' : ''}
                onFocus={() => focus(i)}
                onClick={() => open(p, true)}
              >
                <strong>{p.title}</strong>
                <small>
                  {[
                    p.sku,
                    p.brand,
                    p.category,
                    stage(p),
                    date(p.closed ?? p.registered, true),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </button>
            ))}
          </div>
        )}
        {trimmed && rows.length === 0 && (
          <div className="spotlight-none">No matching projects</div>
        )}
      </div>
    </Modal>
  )
}
function Dashboard({
  data,
  account,
  sync,
  refresh,
  save,
  saveAccountPrefs,
  onSignOut,
  warning,
}: {
  data: Data
  account: AccountPayload
  sync: SyncStatus
  refresh: () => void
  save: (c: Command) => Promise<Project>
  saveAccountPrefs: (next: AccountPreferences) => Promise<AccountPayload>
  onSignOut: () => void
  warning: string
}) {
  const { projects, user, now, logo } = data
  const identity: AccountIdentity = account.identity
  const [route, setRoute] = useState(location.pathname)
  const directory = useMemo(
    () =>
      ['/new', '/master', '/library'].includes(route)
        ? directoryFor(data.library, projects, data.libraryDemo, now)
        : undefined,
    [route, data.library, projects, data.libraryDemo, now],
  )
  const [showCharts, setShowCharts] = useState(true)
  const [q, setQ] = useState<Query>(read)
  const sidebarAvatarRef = useRef<HTMLButtonElement>(null)
  const headerAvatarRef = useRef<HTMLButtonElement>(null)
  const lastTriggerRef = useRef<'sidebar' | 'header'>('sidebar')
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection>('profile')
  const [prefs, setPrefs] = useState<AccountPreferences>(() => {
    const cacheKey = `artflow-acct:${identity.id}`
    try {
      const cached = localStorage.getItem(cacheKey)
      if (cached) {
        return {
          ...account.preferences,
          ...(JSON.parse(cached) as Partial<AccountPreferences>),
        }
      }
    } catch {
      // ignore invalid cache
    }
    return account.preferences
  })
  const [integrations, setIntegrations] = useState<IntegrationEntry[]>(
    account.integrations,
  )
  // Sync server-loaded account preferences on identity change
  useEffect(() => {
    setPrefs(account.preferences)
    setIntegrations(account.integrations)
  }, [account.identity.id])
  // Respect personal landing page ONLY on initial fresh load of "/" with no query params
  const appliedLandingRef = useRef(false)
  useEffect(() => {
    if (appliedLandingRef.current) return
    appliedLandingRef.current = true
    const landing = account.preferences.workspace.landingPage
    if (
      landing &&
      landing !== '/' &&
      location.pathname === '/' &&
      !location.search
    ) {
      history.replaceState({}, '', landing)
      setRoute(landing)
    }
  }, [account.preferences.workspace.landingPage])
  const [modal, show] = useState('')
  const [selection, select] = useState('')
  const [initialProof, setInitialProof] = useState<{
    item?: number
    version?: number
  }>()
  const [results, setResults] = useState({
    title: '',
    rows: [] as Project[],
    previous: [] as Project[],
  })
  const [pinned, setPinned] = useState(
    () => localStorage.nav === 'open' || localStorage.nav === 'pinned',
  )
  const [sidebarExpanded, setSidebarExpanded] = useState(pinned)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const profile = (user.demo ? 'sandbox-' : '') + user.role + '-' + user.name
  const pref = prefs.theme
  const [visit] = useState(Number(localStorage['visit-' + profile]) || now)
  const [intro] = useState(!sessionStorage.intro)
  const marketing = user.role === 'Marketing'
  const homeDeck = route === '/' && showCharts
  const [activeSlide, setActiveSlide] = useState<0 | 1>(0)
  const overviewRef = useRef<HTMLElement>(null)
  const boardSlideRef = useRef<HTMLElement>(null)
  const scope = useMemo(
    () => categoryScope(projects, q.category),
    [projects, q.category],
  )
  const { filtered, active, all } = scope
  const search = useDeferredValue(q.search || '')
  const { board } = useMemo(
    () => boardResults(scope, { ...q, search }, now),
    [scope, q, search, now],
  )
  const selected = projects.find((p) => p.id === selection)
  const open = useCallback<Open>((p, full) => {
    setInitialProof(undefined)
    select(p.id)
    show(full ? 'full' : 'inspector')
  }, [])
  const inspect = useCallback(
    (p: Project, full?: boolean, item?: number, version?: number) => {
      setInitialProof(
        item !== undefined || version !== undefined ? { item, version } : undefined,
      )
      select(p.id)
      show(full ? 'full' : 'inspector')
    },
    [],
  )
  const close = () => {
    show('')
    select('')
    setInitialProof(undefined)
  }
  const prevRouteRef = useRef('/')
  function navigate(to: string, source?: Start) {
    if (to === '/new' && route !== '/new') prevRouteRef.current = route
    history.pushState(
      source
        ? {
            libraryId: source.product.id,
            supplier: source.supplier,
            component: source.component,
          }
        : {},
      '',
      to,
    )
    setRoute(location.pathname)
    setQ(read())
    close()
    window.scrollTo(0, 0)
  }
  const display = (
    title: string,
    rows: Project[],
    previous: Project[] = [],
  ) => {
    setResults({ title, rows, previous })
    show('results')
  }
  useEffect(() => {
    sessionStorage.intro = 'seen'
    localStorage['visit-' + profile] = String(now)
    const pop = () => {
      setRoute(location.pathname)
      setQ(read())
      close()
    }
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show('search')
      }
    }
    window.addEventListener('popstate', pop)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('keydown', key)
    }
  }, [profile, now])
  useEffect(() => {
    if (!marketing) return
    const onShortcut = (e: KeyboardEvent) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.shiftKey ||
        e.key.toLowerCase() !== 'n'
      )
        return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      )
        return
      if (document.querySelector('dialog[open]')) return
      if (location.pathname === '/new') return
      e.preventDefault()
      navigate('/new')
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [marketing, route])
  // Apply theme, reduced motion, density, and date format immediately & cache per account
  useLayoutEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)')
    const root = document.documentElement
    const apply = () => {
      root.dataset.theme = localStorage.lastTheme =
        pref === 'System'
          ? system.matches
            ? 'dark'
            : 'light'
          : pref.toLowerCase()
    }
    apply()
    root.dataset.reducedMotion = String(!!prefs.reducedMotion)
    root.dataset.density = prefs.workspace.density
    setDateFormat(prefs.workspace.dateFormat)
    try {
      localStorage.setItem(`artflow-acct:${identity.id}`, JSON.stringify(prefs))
    } catch {
      // ignore storage errors
    }
    system.addEventListener('change', apply)
    return () => system.removeEventListener('change', apply)
  }, [pref, prefs, identity.id])

  async function applyImmediatePrefs(partial: Partial<AccountPreferences>) {
    const next: AccountPreferences = {
      ...prefs,
      ...partial,
    }
    setPrefs(next)
    try {
      const saved = await saveAccountPrefs(next)
      setPrefs(saved.preferences)
      setIntegrations(saved.integrations)
    } catch {
      // Keep local preference applied optimistically for current tab
    }
  }

  async function persistPreferences(next: AccountPreferences) {
    const saved = await saveAccountPrefs(next)
    setPrefs(saved.preferences)
    setIntegrations(saved.integrations)
  }

  function openSettingsSection(
    section: SettingsSection,
    source: 'sidebar' | 'header' = 'sidebar',
  ) {
    lastTriggerRef.current = source
    setSettingsSection(section)
    show('settings')
  }

  function closeOverlayAndReturnFocus() {
    const wasAccountModal = modal === 'settings' || modal === 'appearance'
    close()
    if (wasAccountModal) {
      requestAnimationFrame(() => {
        const ref =
          lastTriggerRef.current === 'header'
            ? headerAvatarRef.current
            : sidebarAvatarRef.current
        ;(ref ?? headerAvatarRef.current ?? sidebarAvatarRef.current)?.focus()
      })
    }
  }
  function update(fields: Query, replace = false) {
    if (
      modal === 'inspector' &&
      (replace ||
        'category' in fields ||
        'stage' in fields ||
        'department' in fields ||
        'search' in fields)
    )
      close()
    const next = new URLSearchParams(replace ? {} : q)
    for (const [k, v] of Object.entries(fields))
      if (v) next.set(k, v)
      else next.delete(k)
    history[fields.search !== undefined ? 'replaceState' : 'pushState'](
      {},
      '',
      route + (next.size ? '?' + next : ''),
    )
    setQ(read())
  }
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('home-snap', homeDeck)
    if (!homeDeck) {
      setActiveSlide(0)
      return () => root.classList.remove('home-snap')
    }
    const ov = overviewRef.current
    const bd = boardSlideRef.current
    if (!ov || !bd) return () => root.classList.remove('home-snap')
    const ratios = new Map<Element, number>([
      [ov, 1],
      [bd, 0],
    ])
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) ratios.set(e.target, e.intersectionRatio)
        const ovR = ratios.get(ov) ?? 0
        const bdR = ratios.get(bd) ?? 0
        setActiveSlide(bdR > ovR ? 1 : 0)
      },
      { threshold: [0, 0.2, 0.45, 0.7, 0.95] },
    )
    io.observe(ov)
    io.observe(bd)
    let lockUntil = 0
    const onWheel = (e: WheelEvent) => {
      if (
        e.ctrlKey ||
        !matchMedia('(min-width: 900px) and (min-height: 560px)').matches ||
        document.querySelector('dialog[open]')
      )
        return
      if (Date.now() < lockUntil) {
        if (window.scrollY < bd.offsetTop + 20) e.preventDefault()
        return
      }
      const scroller = (e.target as Element | null)?.closest(
        '.lane-body, .list-body',
      ) as HTMLElement | null
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 2) {
        if (e.deltaY > 0) return
        if (e.deltaY < 0 && scroller.scrollTop > 2) return
      }
      const y = window.scrollY
      const boardTop = bd.offsetTop
      const atOverviewEnd = y + window.innerHeight >= boardTop - 32
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
      if (atOverviewEnd && y < boardTop - 16 && e.deltaY > 18) {
        e.preventDefault()
        lockUntil = Date.now() + 620
        bd.scrollIntoView({
          block: 'start',
          behavior: reduced ? 'auto' : 'smooth',
        })
      } else if (Math.abs(y - boardTop) <= 44 && e.deltaY < -18) {
        e.preventDefault()
        lockUntil = Date.now() + 620
        ov.scrollIntoView({
          block: 'start',
          behavior: reduced ? 'auto' : 'smooth',
        })
      }
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      io.disconnect()
      window.removeEventListener('wheel', onWheel)
      root.classList.remove('home-snap')
    }
  }, [homeDeck])
  const scrollToSlide = useCallback((slide: 0 | 1) => {
    const target = slide === 0 ? overviewRef.current : boardSlideRef.current
    if (!target) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    target.scrollIntoView({
      block: 'start',
      behavior: reduced ? 'auto' : 'smooth',
    })
  }, [])
  const clear = () => update({}, true)
  const filterInPlace: Filter = (fields) => {
    update({ stage: '', department: '', health: '', search: '', ...fields })
  }
  const filter: Filter = (fields) => {
    filterInPlace(fields)
    const goBoard = () => {
      const reduced =
        matchMedia('(prefers-reduced-motion: reduce)').matches ||
        prefs.reducedMotion
      ;(
        boardSlideRef.current ??
        document.querySelector('#board-slide') ??
        document.querySelector('#board')
      )?.scrollIntoView({
        block: 'start',
        behavior: reduced ? 'auto' : 'smooth',
      })
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen?.()
        .catch(() => {})
        .finally(() =>
          requestAnimationFrame(() => requestAnimationFrame(goBoard)),
        )
      return
    }
    requestAnimationFrame(goBoard)
  }
  const changes = filtered.filter((p) =>
    p.log.some((e) => e.recorded > visit && e.recorded <= now),
  )
  const counts = projects.filter((p) => !p.closed && !p.state)
  const inspector = modal === 'inspector' && !!selected
  const isLibrary = route === '/library' || route === '/master'
  const title = 'ARTFLOW'
  const renderSidebarAccount = (isCollapsed: boolean) => (
    <AvatarMenu
      identity={identity}
      prefs={prefs}
      placement="sidebar"
      collapsed={isCollapsed}
      triggerRef={sidebarAvatarRef}
      onOpenChange={setAccountMenuOpen}
      onThemeChange={(next: ThemePref) => applyImmediatePrefs({ theme: next })}
      onOpenSettings={(s) => openSettingsSection(s, 'sidebar')}
      onSignOut={onSignOut}
    />
  )
  const headerAvatar = (
    <AvatarMenu
      identity={identity}
      prefs={prefs}
      placement="header"
      triggerRef={headerAvatarRef}
      onThemeChange={(next: ThemePref) => applyImmediatePrefs({ theme: next })}
      onOpenSettings={(s) => openSettingsSection(s, 'header')}
      onSignOut={onSignOut}
    />
  )
  let overlay: ReactNode = null
  if (modal === 'appearance' || modal === 'settings')
    overlay = (
      <SettingsDialog
        initialSection={modal === 'appearance' ? 'appearance' : settingsSection}
        identity={identity}
        prefs={prefs}
        integrations={integrations}
        sync={sync}
        onRetrySync={refresh}
        onApplyImmediate={applyImmediatePrefs}
        onSavePreferences={persistPreferences}
        onClose={closeOverlayAndReturnFocus}
        onSwitchDemoRole={
          identity.demo
            ? (nextRole) => {
                sessionStorage.demoRole = nextRole
                location.reload()
              }
            : undefined
        }
      />
    )
  if (modal === 'search')
    overlay = <Palette projects={projects} open={open} close={close} />
  if (modal === 'results')
    overlay = (
      <Modal title={results.title} close={close}>
        <div className="results">
          {[results.rows, results.previous].map((rows, i) =>
            i && !rows.length ? null : (
              <div key={i}>
                {results.previous.length > 0 && (
                  <h3>{i ? 'Previous period' : 'Selected period'}</h3>
                )}
                {rows.length ? (
                  rows.map((p) => (
                    <button key={p.id} onClick={() => open(p, true)}>
                      {p.title}
                      <small>
                        {stage(p)} · {date(p.closed ?? p.log.at(-1)?.recorded)}
                      </small>
                    </button>
                  ))
                ) : (
                  <Empty>No records to show</Empty>
                )}
              </div>
            ),
          )}
        </div>
      </Modal>
    )
  if (selected && (inspector || modal === 'full'))
    overlay = (
      <Inspector
        key={`${selected.id}:${initialProof?.item ?? ''}:${initialProof?.version ?? ''}`}
        p={selected}
        full={!inspector}
        initialProof={initialProof}
        user={user}
        now={now}
        close={close}
        expand={() => show('full')}
        save={async (c) => {
          await save(c)
        }}
      />
    )
  return (
    <div
      className={
        'shell ' +
        (pinned ? 'is-pinned ' : '') +
        (sidebarExpanded ? 'is-expanded ' : '') +
        (inspector ? 'inspecting' : '')
      }
    >
      {intro && (
        <div className="intro">
          <Brand logo={logo} />
        </div>
      )}
      <SidebarRail
        route={route}
        isLibrary={isLibrary}
        marketing={marketing}
        logo={logo}
        projects={projects}
        now={now}
        pinned={pinned}
        onTogglePin={() => {
          setPinned((prev) => {
            const next = !prev
            localStorage.nav = next ? 'pinned' : 'closed'
            return next
          })
        }}
        onNavigate={navigate}
        onInspect={inspect}
        accountMenuOpen={accountMenuOpen}
        renderAccount={renderSidebarAccount}
        onExpandedChange={setSidebarExpanded}
      />
      {(() => {
        const topHeader = (
          <header className="top row between">
            <div className="headline">
              <div className="row">
                <h1>{title}</h1>
                {user.demo && (
                  <button className="demo" onClick={() => show('settings')}>
                    <FlaskConical size={16} />
                    Demo data
                  </button>
                )}
              </div>
            </div>
            <div className="row actions">
              <button
                className="command"
                title="Search (Ctrl + K)"
                aria-label="Search"
                onClick={() => show('search')}
              >
                <Search />
              </button>
              <button
                title="Notifications"
                aria-label="Notifications"
                onClick={() => display('Changes since last visit', changes)}
              >
                <Bell />
                {changes.length > 0 && <i />}
              </button>
              <span className="acct-header-mobile-only">{headerAvatar}</span>
            </div>
          </header>
        )
        const categoryStrip = !isLibrary && (
          <div className="row between strip">
            <div className="categories">
              {['All projects', ...categories].map((c) => {
                const Icon = icons[c],
                  is = (q.category || 'All projects') === c
                return (
                  <button
                    key={c}
                    aria-pressed={is}
                    onClick={() =>
                      update({
                        category: c === 'All projects' ? '' : c,
                        health: '',
                        department: '',
                        stage: '',
                        search: '',
                      })
                    }
                  >
                    {is && (
                      <motion.i
                        layoutId="category"
                        transition={{ duration: 0.24 }}
                      />
                    )}
                    {c !== 'All projects' && <Icon size={19} />}
                    {c === 'All projects' ? 'All' : c}
                    <small>
                      {c === 'All projects'
                        ? counts.length
                        : counts.filter((p) => p.category === c).length}
                    </small>
                  </button>
                )
              })}
            </div>
          </div>
        )
        const chartsBlock = (route === '/' && showCharts) && (
          <>
            <LivingSankey
              category={q.category}
              activeHealth={q.health}
              department={q.department}
              activeProjects={active}
              reset={clear}
              all={all}
              now={now}
              filter={filter}
            />
            <div className="charts">
              <Trend
                projects={filtered}
                active={active}
                q={q}
                now={now}
                change={update}
                show={display}
              />
              <Workload
                department={q.department}
                all={all}
                now={now}
                filter={filter}
              />
            </div>
          </>
        )
        const boardBlock = route === '/' && (
          <Board
            role={user.role}
            navigate={navigate}
            key={route}
            create={marketing ? () => show('create') : undefined}
            board={board}
            q={q}
            change={update}
            clear={clear}
            open={open}
            now={now}
            selected={selection}
            activity={false}
          />
        )

        if (homeDeck) {
          return (
            <div className="workspace home-deck" data-slide={activeSlide}>
              <section
                ref={overviewRef}
                id="overview-slide"
                className="home-slide home-slide-overview"
                aria-label="Command overview"
              >
                {topHeader}
                <div className="home-overview-inner">
                  {warning && (
                    <p role="alert" className="bad">
                      {warning} · Showing last successful snapshot{' '}
                      <button onClick={refresh}>Retry</button>
                    </p>
                  )}
                  <Brief user={user} now={now} />
                  {!active.length && (
                    <small>No active projects in this view.</small>
                  )}
                  {categoryStrip}
                  {chartsBlock}
                </div>
                <div className="home-cue-wrap">
                  <button
                    type="button"
                    className="home-next-cue"
                    onClick={() => scrollToSlide(1)}
                  >
                    <ChevronDown size={15} />
                    <span>
                      Project board · {board.length}{' '}
                      {board.length === 1 ? 'project' : 'projects'}
                    </span>
                  </button>
                </div>
              </section>

              <main
                ref={boardSlideRef}
                id="board-slide"
                className="home-slide home-slide-board"
              >
                <div className="home-slide-bar">
                  <button
                    type="button"
                    className="home-back-cue"
                    onClick={() => scrollToSlide(0)}
                  >
                    <ChevronUp size={15} />
                    <span>Overview</span>
                  </button>
                  <div className="home-mini-cats" aria-label="Filter category">
                    {['All projects', ...categories].map((c) => {
                      const is = (q.category || 'All projects') === c
                      return (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={is}
                          onClick={() =>
                            update({
                              category: c === 'All projects' ? '' : c,
                              health: '',
                              department: '',
                              stage: '',
                              search: '',
                            })
                          }
                        >
                          {c === 'All projects' ? 'All' : c}
                        </button>
                      )
                    })}
                  </div>
                  <div className="home-bar-right">
                    <button
                      type="button"
                      className="home-bar-icon"
                      title="Search (Ctrl + K)"
                      aria-label="Search"
                      onClick={() => show('search')}
                    >
                      <Search size={15} />
                    </button>
                  </div>
                </div>
                {boardBlock}
              </main>

              <nav className="home-dock" aria-label="Home view switcher">
                <button
                  type="button"
                  aria-current={activeSlide === 0 ? 'true' : undefined}
                  onClick={() => scrollToSlide(0)}
                >
                  <i />
                  <span>Overview</span>
                </button>
                <button
                  type="button"
                  aria-current={activeSlide === 1 ? 'true' : undefined}
                  onClick={() => scrollToSlide(1)}
                >
                  <i />
                  <span>Board</span>
                </button>
              </nav>
            </div>
          )
        }

        if (route === '/new') {
          const context = history.state
          const product = directory?.products.find(
            (p) => p.id === context?.libraryId,
          )
          const start = product
            ? {
                product,
                supplier: context.supplier,
                component: context.component,
              }
            : undefined
          return (
            <div className="workspace workspace-new">
              {topHeader}
              <main>
                <NewWorkflowPage directory={directory!} start={start}
                  user={user}
                  projects={projects}
                  now={now}
                  back={() => navigate(prevRouteRef.current || '/')}
                  save={async (c) => {
                    const p = await save(c)
                    navigate('/')
                    open(p)
                  }}
                />
              </main>
            </div>
          )
        }

        return (
          <div className="workspace">
            {topHeader}
            <main>
              {warning && route !== '/activity' && (
                <p role="alert" className="bad">
                  {warning} · Showing last successful snapshot{' '}
                  <button onClick={refresh}>Retry</button>
                </p>
              )}
              {route === '/' && (
                <>
                  <Brief user={user} now={now} />
                  {!active.length && (
                    <small>No active projects in this view.</small>
                  )}
                </>
              )}
              {route === '/activity' && (
                <Suspense fallback={<div role="status">Loading activity…</div>}>
                  <ActivityPage
                    projects={projects}
                    now={now}
                    profile={profile}
                    warning={warning}
                    refresh={refresh}
                    inspect={inspect}
                    q={q}
                    change={update}
                  />
                </Suspense>
              )}
              {route === '/analytics' && (
                <Suspense
                  fallback={<div role="status">Loading analytics…</div>}
                >
                  <Analytics
                    projects={projects}
                    now={now}
                    open={open}
                    display={display}
                  />
                </Suspense>
              )}
              {route !== '/analytics' && route !== '/activity' && categoryStrip}
              {chartsBlock}
              {boardBlock}
              {isLibrary && directory && (
                <Suspense fallback={<div role="status">Loading library…</div>}>
                  <Library
                    key={user.role}
                    projects={projects}
                    directory={directory}
                    demo={data.libraryDemo}
                    user={user}
                    now={now}
                    save={save}
                    launch={
                      user.role === 'Marketing'
                        ? (s) => navigate('/new', s)
                        : undefined
                    }
                    register={marketing ? async (fields) => {
                      const res = await fetch('/api/projects', {
                        method: 'POST',
                        headers: {
                          ...buildHeaders(),
                          'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({ kind: 'register', fields }),
                      })
                      const result = await res.json()
                      if (!res.ok)
                        throw Error(result.error || 'Registration failed')
                      await refresh()
                      return result
                    } : undefined}
                  />
                </Suspense>
              )}
            </main>
          </div>
        )
      })()}
      {overlay}
    </div>
  )
}
function App() {
  const [data, set] = useState<Data>(),
    [account, setAccount] = useState<AccountPayload>(),
    [warning, warn] = useState(''),
    [signedOut, setSignedOut] = useState(
      () => sessionStorage.getItem('artflowSignedOut') === '1',
    ),
    [sync, setSync] = useState<SyncStatus>({ state: 'unknown' })
  const request = useRef(0)

  async function refresh() {
    const id = ++request.current
    setSync((prev) => ({ ...prev, state: 'syncing', error: undefined }))
    try {
      const reqHeaders = buildHeaders()
      const [projRes, acctRes] = await Promise.all([
        fetch('/api/projects', { headers: reqHeaders }),
        fetch('/api/account/preferences', { headers: reqHeaders }),
      ])
      if (!projRes.ok) throw Error('Cannot load records')
      const snapshot: Data = await projRes.json()
      const acctPayload: AccountPayload | null = acctRes.ok
        ? await acctRes.json()
        : null
      if (request.current === id) {
        set(snapshot)
        if (acctPayload) {
          setAccount(acctPayload)
        } else {
          setAccount((prev) =>
            prev || {
              identity: {
                id: `${snapshot.user.demo ? 'demo' : 'basic'}:${snapshot.user.role}`,
                role: snapshot.user.role,
                name: snapshot.user.name,
                email:
                  snapshot.user.role === 'Admin'
                    ? 'admin@qfi.qa'
                    : 'marketing@qfi.qa',
                designation:
                  snapshot.user.role === 'Admin'
                    ? 'Operations & Quality Oversight'
                    : 'Brand & Packaging Coordinator',
                company: 'Qatar Foods Industries',
                demo: snapshot.user.demo,
                authProvider: snapshot.user.demo ? 'demo' : 'basic',
              },
              preferences: defaultPreferencesFor(snapshot.user),
              integrations: [],
              version: '2.4.0',
              updatedAt: null,
            },
          )
        }
        warn('')
        setSync({ state: 'synced', lastSuccessAt: Date.now() })
      }
    } catch {
      if (id === request.current) {
        const msg = navigator.onLine
          ? 'Could not load projects'
          : 'Network unavailable'
        warn(msg)
        setSync((prev) => ({
          state: 'error',
          lastSuccessAt: prev.lastSuccessAt,
          error: msg,
        }))
      }
    }
  }

  useEffect(() => {
    if (signedOut) return
    refresh()
    const t = setInterval(refresh, 60000)
    return () => clearInterval(t)
  }, [signedOut])

  async function save(c: Command) {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(c),
    })
    if (!res.ok) throw Error((await res.json()).error || 'Save failed')
    const p: Project = await res.json()
    request.current++
    set(
      (d) =>
        d && {
          ...d,
          projects: [p, ...d.projects.filter((old) => old.id !== p.id)],
        },
    )
    await refresh()
    return p
  }

  async function saveAccountPrefs(
    next: AccountPreferences,
  ): Promise<AccountPayload> {
    const res = await fetch('/api/account/preferences', {
      method: 'PUT',
      headers: { ...buildHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      throw Error(body.error || 'Could not save preferences')
    }
    const payload: AccountPayload = await res.json()
    setAccount(payload)
    return payload
  }

  async function handleSignOut() {
    try {
      await fetch('/api/auth/signout', {
        method: 'POST',
        headers: buildHeaders(),
      })
    } catch {
      // proceed with client sign-out cleanly
    }
    sessionStorage.setItem('artflowSignedOut', '1')
    sessionStorage.removeItem('demoRole')
    sessionStorage.removeItem('intro')
    setSignedOut(true)
  }

  if (signedOut) {
    return (
      <SignedOutScreen
        demo={account?.identity.demo ?? data?.user.demo ?? true}
        onEnterRole={(nextRole) => {
          sessionStorage.setItem('demoRole', nextRole)
          sessionStorage.removeItem('artflowSignedOut')
          setSignedOut(false)
          location.reload()
        }}
        onReconnectBasic={() => {
          sessionStorage.removeItem('artflowSignedOut')
          setSignedOut(false)
          location.reload()
        }}
      />
    )
  }

  return data && account ? (
    <Dashboard
      data={data}
      account={account}
      sync={sync}
      refresh={refresh}
      save={save}
      saveAccountPrefs={saveAccountPrefs}
      onSignOut={handleSignOut}
      warning={warning}
    />
  ) : warning ? (
    <Empty>
      {warning}
      <button onClick={refresh}>Retry</button>
    </Empty>
  ) : (
    <div className="skeleton" aria-label="Loading projects">
      <div />
      <div />
      <div />
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
)
