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
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './emerald.css'
import './signature.css'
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
  portfolio,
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
  const rows = projects
    .filter((p) => searchable(p, term))
    .sort((a, b) => Number(!!a.closed) - Number(!!b.closed))
    .slice(0, 60)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])
  return (
    <Modal title="Command search" close={close}>
      <div
        className="palette"
        onKeyDown={(e) => {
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
        <input
          data-focus
          placeholder="Projects, SKUs, proofs, suppliers or activity"
          value={term}
          onChange={(e) => {
            set(e.target.value)
            focus(0)
          }}
        />
        <div ref={ref}>
          {rows.map((p, i) => (
            <button
              key={p.id}
              className={i === index ? 'selected' : ''}
              onFocus={() => focus(i)}
              onClick={() => open(p, true)}
            >
              {p.title}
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
        {!rows.length && <Empty>No matching records</Empty>}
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
  const clear = () => update({}, true)
  const filterInPlace: Filter = (fields) => {
    update({ stage: '', department: '', health: '', search: '', ...fields })
  }
  const filter: Filter = (fields) => {
    filterInPlace(fields)
    requestAnimationFrame(() =>
      document.querySelector('#board')?.scrollIntoView({ block: 'start' }),
    )
  }
  const changes = filtered.filter((p) =>
    p.log.some((e) => e.recorded > visit && e.recorded <= now),
  )
  const counts = projects.filter((p) => !p.closed && !p.state)
  const inspector = modal === 'inspector' && !!selected
  const title =
    route === '/' ? 'ARTFLOW' : paths.find((p) => p[0] === route)?.[1]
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
        key={selected.id}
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
      <div className="workspace">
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
            {route === '/' && (
              <button
                title={showCharts ? 'Hide charts' : 'Show charts'}
                aria-expanded={showCharts}
                onClick={() => setShowCharts(!showCharts)}
              >
                <ChartNoAxesColumn />
              </button>
            )}
            {avatar}
          </div>
        </header>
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
          {route !== '/master' && (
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
          )}
          {((route === '/' && showCharts) || route === '/analytics') && (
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
                  filter={
                    route === '/'
                      ? filter
                      : (f) =>
                          display(
                            'Matching projects',
                            portfolio(
                              projects,
                              { category: q.category, ...f },
                              now,
                            ).board,
                          )
                  }
                />
              </div>
            </>
          )}
          {(route === '/' || route === '/activity') && (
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
              activity={route === '/activity'}
            />
          )}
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
