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
  House,
  Activity,
  ChartNoAxesColumn,
  FlaskConical,
  CircleUserRound,
  Layers,
  Settings,
  Sun,
  Moon,
  PanelLeft,
  Search,
  Bell,
  RefreshCw,
  Plus,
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
import { Botanical } from './Botanical'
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
  type Filter,
  type Query,
} from './metrics'
import { icons, Empty, Modal, Tabs } from './ui'
import { LivingSankey, Trend, Workload } from './Charts'
import { Inspector } from './Inspector'
import { Board, type Open } from './Board'
import { NewProjectWizard } from './NewProjectWizard'
const ActivityPage = lazy(() => import('./ActivityPage'))
const Analytics = lazy(() => import('./Analytics'))
type Data = { projects: Project[]; user: User; now: number; logo: boolean }
const role = sessionStorage.getItem('demoRole') || 'Admin'
const headers = { 'X-Demo-Role': role, 'X-Artflow': '1' }

const paths = [
  ['/', 'Home', House],
  ['/activity', 'Activity', Activity],
  ['/analytics', 'Analytics', ChartNoAxesColumn],
  ['/master', 'Master', Layers],
] as const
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
  refresh,
  save,
  warning,
}: {
  data: Data
  refresh: () => void
  save: (c: Command) => Promise<Project>
  warning: string
}) {
  const { projects, user, now, logo } = data
  const [route, setRoute] = useState(location.pathname)
  const [showCharts, setShowCharts] = useState(true)
  const [q, setQ] = useState<Query>(read)
  // Only the wide demo opens with a review selected. Never infer a selection in live records.
  const [initial] = useState(() => {
    if (
      !user.demo ||
      user.role !== 'Admin' ||
      route !== '/' ||
      location.search ||
      !matchMedia('(min-width:1260px)').matches
    )
      return
    return projects
      .filter((p) => stage(p) === 'In review')
      .sort((a, b) => b.registered - a.registered)[0]?.id
  })
  const [modal, show] = useState(initial ? 'inspector' : '')
  const [selection, select] = useState(initial || '')
  const [results, setResults] = useState({
    title: '',
    rows: [] as Project[],
    previous: [] as Project[],
  })
  const [expanded, expand] = useState(() =>
    localStorage.nav
      ? localStorage.nav === 'open'
      : matchMedia(user.demo ? '(min-width:1260px)' : '(min-width:1320px)')
          .matches,
  )
  const profile = (user.demo ? 'sandbox-' : '') + user.role + '-' + user.name
  const [pref, theme] = useState<string>(
    localStorage[profile] || (user.role === 'Admin' ? 'Dark' : 'Light'),
  )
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
  const [activityProof, setActivityProof] = useState<{
    item?: number
    version?: number
  }>({})
  const open = useCallback<Open>((p, full) => {
    setActivityProof({})
    select(p.id)
    show(full ? 'full' : 'inspector')
  }, [])
  const close = () => {
    show('')
    select('')
  }
  function navigate(to: string) {
    history.pushState({}, '', to)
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
  useLayoutEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      localStorage[profile] = pref
      document.documentElement.dataset.theme = localStorage.lastTheme =
        pref === 'System'
          ? system.matches
            ? 'dark'
            : 'light'
          : pref.toLowerCase()
    }
    apply()
    system.addEventListener('change', apply)
    return () => system.removeEventListener('change', apply)
  }, [pref, profile])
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
        !matchMedia('(min-width: 960px) and (min-height: 680px)').matches ||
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
    requestAnimationFrame(() => {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
      ;(
        document.querySelector('#board-slide') ??
        document.querySelector('#board')
      )?.scrollIntoView({
        block: 'start',
        behavior: reduced ? 'auto' : 'smooth',
      })
    })
  }
  const changes = filtered.filter((p) =>
    p.log.some((e) => e.recorded > visit && e.recorded <= now),
  )
  const counts = projects.filter((p) => !p.closed && !p.state)
  const inspector = modal === 'inspector' && !!selected
  const title =
    route === '/' || route === '/analytics' || route === '/activity'
      ? 'ARTFLOW'
      : paths.find((p) => p[0] === route)?.[1]
  const appearance = (
    <button
      title="Appearance"
      aria-label="Appearance"
      onClick={() => show('appearance')}
    >
      {pref === 'Light' ? <Sun /> : <Moon />}
      <span>Appearance</span>
    </button>
  )
  const settings = (
    <button
      title="Settings"
      aria-label="Settings"
      onClick={() => show('settings')}
    >
      <Settings />
      <span>Settings</span>
    </button>
  )
  const avatar = (
    <button
      title={user.name}
      aria-label="User profile"
      className="avatar"
      onClick={() => show('settings')}
    >
      <CircleUserRound />
    </button>
  )
  let overlay: ReactNode = null
  if (modal === 'appearance' || modal === 'settings')
    overlay = (
      <Modal
        title={modal === 'appearance' ? 'Appearance' : 'Settings'}
        close={close}
      >
        <div className="settings">
          <strong>
            {user.name} · {user.role}
          </strong>
          <small>
            {user.demo
              ? 'Demo mode · Sample records reset on server restart'
              : 'Operational records'}{' '}
            · Asia/Qatar
          </small>
          <button className="outline" onClick={refresh}>
            <RefreshCw size={14} />
            Refresh · Updated {date(now).slice(-5)} AST
          </button>
          <Tabs
            options={['Light', 'Dark', 'System']}
            id="theme"
            value={pref}
            set={theme}
          />
          {user.demo && (
            <button
              className="outline"
              onClick={() => {
                sessionStorage.demoRole = marketing ? 'Admin' : 'Marketing'
                location.reload()
              }}
            >
              Switch to {marketing ? 'Admin' : 'Marketing'} demo
            </button>
          )}
        </div>
      </Modal>
    )
  if (modal === 'create' && marketing)
    overlay = (
      <Modal title="New request" variant="ios-sheet" close={close}>
        <NewProjectWizard
          userName={user.name}
          projects={projects}
          close={close}
          save={async (c) => {
            const p = await save(c)
            clear()
            open(p)
          }}
        />
      </Modal>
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
        key={
          route === '/activity'
            ? JSON.stringify([selected.id, activityProof])
            : selected.id
        }
        initialProof={route === '/activity' ? activityProof : undefined}
        p={selected}
        full={!inspector}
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
        (expanded ? 'expanded ' : '') +
        (inspector ? 'inspecting' : '')
      }
    >
      {intro && (
        <div className="intro">
          <Brand logo={logo} />
        </div>
      )}
      <aside>
        <button
          title="Toggle navigation"
          aria-label="Toggle navigation"
          aria-expanded={expanded}
          onClick={() => {
            localStorage.nav = expanded ? 'closed' : 'open'
            expand(!expanded)
          }}
        >
          <PanelLeft />
        </button>
        {expanded && (
          <>
            <Botanical />
            <Brand logo={logo} />
          </>
        )}
        <nav>
          {paths.map(([path, label, Icon]) => (
            <a
              key={path}
              href={path}
              onClick={(e) => {
                if (
                  !e.ctrlKey &&
                  !e.metaKey &&
                  !e.altKey &&
                  !e.shiftKey &&
                  e.button === 0
                ) {
                  e.preventDefault()
                  navigate(path)
                }
              }}
              aria-label={label}
              title={label}
              className={route === path ? 'selected' : ''}
            >
              <Icon />
              <span>{label}</span>
            </a>
          ))}
        </nav>
        <footer>
          {settings}
          {appearance}
        </footer>
      </aside>
      {(() => {
        const topHeader = (
          <header className="top row between" data-page={route}>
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
              <button
                type="button"
                className={'analytics-pill ' + (route === '/analytics' ? 'selected' : '')}
                title="Analytics view"
                onClick={() => navigate('/analytics')}
              >
                <ChartNoAxesColumn size={16} />
                <span>Analytics</span>
              </button>
              {marketing && (
                <button
                  type="button"
                  className="primary new-project-pill"
                  aria-label="New Project"
                  onClick={() => show('create')}
                >
                  <Plus size={16} />
                  <span>New Project</span>
                </button>
              )}
              {avatar}
            </div>
          </header>
        )
        const categoryStrip = route !== '/master' && (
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
              filter={filterInPlace}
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
                    {marketing && (
                      <button
                        type="button"
                        className="primary new-project-pill"
                        aria-label="New Project"
                        onClick={() => show('create')}
                      >
                        <Plus size={15} />
                        <span>New Project</span>
                      </button>
                    )}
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

        return (
          <div className="workspace">
            {topHeader}
            <main>
              {warning && (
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
              {route === '/analytics' && (
                <Suspense fallback={<div role="status">Loading analytics…</div>}>
                  <Analytics
                    projects={projects}
                    now={now}
                    open={open}
                    display={display}
                  />
                </Suspense>
              )}
              {route === '/activity' && (
                <Suspense fallback={<div role="status">Loading activity…</div>}>
                  <ActivityPage
                    projects={projects}
                    now={now}
                    profile={profile}
                    warning={warning}
                    refresh={refresh}
                    q={q}
                    change={update}
                    create={marketing ? () => show('create') : undefined}
                    inspect={(p, full, item, version) => {
                      open(p, full)
                      setActivityProof({ item, version })
                    }}
                  />
                </Suspense>
              )}
              {route !== '/analytics' && route !== '/activity' && categoryStrip}
              {chartsBlock}
              {boardBlock}
              {route === '/master' && (
                <section className="panel results">
                  <h2>Project SKUs</h2>
                  <small>From recorded projects only</small>
                  {projects
                    .filter((p) => p.sku)
                    .map((p) => (
                      <button key={p.id} onClick={() => open(p, true)}>
                        {p.sku} · {p.title}
                      </button>
                    ))}
                </section>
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
    [warning, warn] = useState('')
  const request = useRef(0)
  async function refresh() {
    const id = ++request.current
    try {
      const res = await fetch('/api/projects', { headers })
      if (!res.ok) throw Error('Cannot load records')
      const snapshot = await res.json()
      if (request.current === id) {
        set(snapshot)
        warn('')
      }
    } catch {
      if (id === request.current)
        warn(
          navigator.onLine ? 'Could not load projects' : 'Network unavailable',
        )
    }
  }
  useEffect(() => {
    refresh()
    const t = setInterval(refresh, 60000)
    return () => clearInterval(t)
  }, [])
  async function save(c: Command) {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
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
  return data ? (
    <Dashboard data={data} refresh={refresh} save={save} warning={warning} />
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
