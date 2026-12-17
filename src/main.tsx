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
  Layers,
  Settings,
  Sun,
  Moon,
  PanelLeft,
  Search,
  Bell,
  Plus,
  RefreshCw,
  Sunrise,
  Sunset,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import './style.css'
import './emerald.css'
import { Botanical } from './Botanical'
import {
  categories,
  departments,
  stage,
  type Project,
  type User,
  type Command,
} from './domain'
import {
  portfolio,
  dateInput,
  date,
  searchable,
  type Filter,
  type Query,
} from './metrics'
import { icons, Empty, Modal, Tabs } from './ui'
import { LivingSankey, Trend, Workload } from './Charts'
import { Inspector } from './Inspector'
import { Board, type Open } from './Board'
import { Workflow } from './Forms'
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
  const deferredTerm = useDeferredValue(term)
  const rows = useMemo(
    () =>
      projects
        .filter((p) => searchable(p, deferredTerm))
        .sort((a, b) => Number(!!a.closed) - Number(!!b.closed))
        .slice(0, 60),
    [projects, deferredTerm],
  )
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
  const [route, setRoute] = useState(() => location.pathname)
  const [q, setQ] = useState<Query>(read)
  const [modal, show] = useState('')
  const [selection, select] = useState('')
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
  const [showCharts, setShowCharts] = useState(true)
  const profile = (user.demo ? 'sandbox-' : '') + user.role + '-' + user.name
  const [pref, theme] = useState<string>(
    localStorage[profile] || (user.role === 'Admin' ? 'Dark' : 'Light'),
  )
  const [visit] = useState(Number(localStorage['visit-' + profile]) || now)
  const [intro] = useState(!sessionStorage.intro)
  const marketing = user.role === 'Marketing'
  const deferredSearch = useDeferredValue(q.search || '')
  const query = useMemo(
    () => (deferredSearch === (q.search || '') ? q : { ...q, search: deferredSearch }),
    [q, deferredSearch],
  )
  const { filtered, active, all, board } = useMemo(
    () => portfolio(projects, query, now),
    [projects, query, now],
  )
  const selected = useMemo(
    () => (selection ? projects.find((p) => p.id === selection) : undefined),
    [projects, selection],
  )
  const open: Open = useCallback((p, full) => {
    select(p.id)
    show(full ? 'full' : 'inspector')
  }, [])
  const close = useCallback(() => {
    show('')
    select('')
  }, [])
  const navigate = useCallback(
    (to: string, replace = false) => {
      const url = new URL(to, location.origin)
      history[replace ? 'replaceState' : 'pushState'](
        {},
        '',
        url.pathname + url.search,
      )
      setRoute(url.pathname)
      setQ(Object.fromEntries(new URLSearchParams(url.search)))
      close()
      window.scrollTo({ top: 0, behavior: 'auto' })
    },
    [close],
  )
  const display = useCallback(
    (title: string, rows: Project[], previous: Project[] = []) => {
      setResults({ title, rows, previous })
      show('results')
    },
    [],
  )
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
  }, [profile, now, close])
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
  const update = useCallback(
    (fields: Query, replace = false) => {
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
    },
    [modal, close, q, route],
  )
  const clear = useCallback(() => update({}, true), [update])
  const filter: Filter = useCallback(
    (fields) => {
      update({ stage: '', department: '', health: '', search: '', ...fields })
      requestAnimationFrame(() =>
        document.querySelector('#board')?.scrollIntoView({ block: 'start' }),
      )
    },
    [update],
  )
  const { changes, highlights, top, late, ready, corrections } = useMemo(() => {
    const changes = filtered.filter((p) =>
      p.log.some((e) => e.recorded > visit && e.recorded <= now),
    )
    const visitEvents = changes.flatMap((p) =>
      p.log.filter((e) => e.recorded > visit && e.recorded <= now),
    )
    const updates = [
      ['approvals', / approved ·/],
      ['new projects', /^Project registered/],
      ['tickets closed', /^Ticket closed/],
      ['revisions', /^Revision /],
    ] as const
    const highlights = updates
      .map(([label, re]) => ({
        label,
        count: visitEvents.filter((e) => re.test(e.label)).length,
      }))
      .filter((u) => u.count)
      .map((u) => u.count + ' ' + u.label)
      .join(' · ')
    const counts = departments
      .map((owner) => ({
        owner,
        n: all.filter((a) => a.gate.owner === owner).length,
      }))
      .sort((a, b) => b.n - a.n)
    const top = counts[0],
      late = all.filter((a) => a.gate.due < now).length,
      ready = active.filter((p) => stage(p) === 'Sign-off').length
    const corrections = all.filter(
      (a) =>
        a.item?.versions.at(-1)?.correction === a.gate &&
        a.gate.owner === 'Supplier',
    )
    return { changes, highlights, top, late, ready, corrections }
  }, [filtered, visit, now, all, active])
  const categoryCounts = useMemo(() => {
    const openProjects = projects.filter((p) => !p.closed && !p.state)
    const map = new Map<string, number>([['All projects', openProjects.length]])
    for (const c of categories) map.set(c, 0)
    for (const p of openProjects)
      map.set(p.category, (map.get(p.category) || 0) + 1)
    return map
  }, [projects])
  const hr = Number(dateInput(now).slice(11, 13))
  const Greeting = hr < 12 ? Sunrise : hr < 18 ? Sun : Sunset
  const inspector = modal === 'inspector' && !!selected
  const title =
    route === '/' ? 'Project analytics' : paths.find((p) => p[0] === route)?.[1]
  const shortcut = navigator.platform.toLowerCase().includes('mac')
    ? '⌘K'
    : 'Ctrl+K'
  const initials =
    user.name
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || user.role[0]
  const accountLabel = user.demo
    ? `Demo ${user.role}`
    : `${user.name.split(' ')[0]} · ${user.role}`
  const subtitle =
    route === '/'
      ? `Updated ${date(now).slice(-5)} AST · ${active.length} active`
      : route === '/activity'
        ? `${projects.length} total records · Updated ${date(now).slice(-5)} AST`
        : route === '/analytics'
          ? `Portfolio flow & turnaround · ${active.length} active`
          : `Recorded SKUs · ${projects.filter((p) => p.sku).length} items`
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
      type="button"
      title={`${user.name} · ${user.role}${user.demo ? ' (Demo)' : ''}`}
      aria-label="User profile"
      className="avatar account-chip"
      onClick={() => show('settings')}
    >
      <span className="avatar-badge">{initials}</span>
      <span className="account-label">{accountLabel}</span>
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
  if (modal === 'create')
    overlay = (
      <Modal title="New request" close={close}>
        <Workflow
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
              aria-label={label}
              title={label}
              className={route === path ? 'selected' : ''}
              onClick={(e) => {
                if (
                  !e.metaKey &&
                  !e.ctrlKey &&
                  !e.shiftKey &&
                  !e.altKey &&
                  e.button === 0
                ) {
                  e.preventDefault()
                  navigate(path)
                }
              }}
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
            <h1>{title}</h1>
            <div className="subtitle">
              <span>Qatar Foods Industries</span>
              <span>·</span>
              <span>{subtitle}</span>
            </div>
          </div>
          <div className="row actions">
            {marketing && (
              <button
                type="button"
                className="primary"
                aria-label="Create project"
                onClick={() => show('create')}
              >
                <Plus size={16} />
                <span>Create project</span>
              </button>
            )}
            <button
              type="button"
              className="command"
              title={`Search (${shortcut})`}
              aria-label="Search"
              onClick={() => show('search')}
            >
              <Search size={15} />
              <span className="command-label">Search projects…</span>
              <kbd>{shortcut}</kbd>
            </button>
            <button
              type="button"
              className="notif-btn"
              title="Notifications"
              aria-label={
                changes.length
                  ? `Notifications (${changes.length} updates)`
                  : 'Notifications'
              }
              onClick={() => display('Changes since last visit', changes)}
            >
              <Bell size={18} />
              {changes.length > 0 && (
                <span className="notif-count" aria-hidden="true">
                  {changes.length > 99 ? '99+' : changes.length}
                </span>
              )}
            </button>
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
            <section className="brief">
              <div className="brief-head row">
                <h2>
                  <Greeting size={18} /> Good{' '}
                  {hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : 'evening'}
                  {user.name !== user.role && !user.demo
                    ? ', ' + user.name.split(' ')[0]
                    : ''}
                  .
                </h2>
              </div>
              <div className="summary">
                {active.length ? (
                  <>
                    <button onClick={() => filter({})}>
                      {active.length} active{' '}
                      {active.length === 1 ? 'project' : 'projects'}
                    </button>{' '}
                    across {new Set(active.map((p) => p.category)).size}{' '}
                    {q.category ? 'category' : 'categories'}.{' '}
                    {top.n > 0 && (
                      <>
                        {top.owner} leads with{' '}
                        <button
                          onClick={() => filter({ department: top.owner })}
                        >
                          {top.n} pending actions
                        </button>
                        .{' '}
                      </>
                    )}
                    <button onClick={() => filter({ stage: 'Sign-off' })}>
                      {ready} ready for sign-off
                    </button>{' '}
                    ·{' '}
                    <button
                      className={late ? 'bad' : ''}
                      onClick={() => filter({ health: 'Overdue' })}
                    >
                      {late} overdue actions
                    </button>
                    {!!corrections.length && (
                      <>
                        {' '}
                        ·{' '}
                        <button
                          onClick={() =>
                            display('Supplier corrections', [
                              ...new Set(corrections.map((a) => a.project)),
                            ])
                          }
                        >
                          {corrections.length} supplier corrections
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  'No active projects in this view.'
                )}
                {!!changes.length && (
                  <>
                    {' '}
                    ·{' '}
                    <button
                      onClick={() =>
                        display('Changes since last visit', changes)
                      }
                    >
                      Since your last visit ·{' '}
                      {highlights || changes.length + ' updated projects'}
                    </button>
                  </>
                )}
              </div>
            </section>
          )}
          {route !== '/master' && (
            <div className="row between strip">
              <div className="categories">
                {['All projects', ...categories].map((c) => {
                  const Icon = icons[c],
                    is = (q.category || 'All projects') === c,
                    count = categoryCounts.get(c) ?? 0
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
                      {c !== 'All projects' && <Icon size={18} />}
                      <span>{c === 'All projects' ? 'All' : c}</span>
                      <small className="cat-count">{count}</small>
                    </button>
                  )
                })}
              </div>
              {route === '/' && (
                <button
                  type="button"
                  className="charts-toggle"
                  aria-expanded={showCharts}
                  onClick={() => setShowCharts((v) => !v)}
                >
                  <ChartNoAxesColumn size={15} />
                  <span>{showCharts ? 'Hide charts' : 'Show charts'}</span>
                </button>
              )}
            </div>
          )}
          <motion.div
            key={route}
            className="route-view"
            initial={{ opacity: 0.01 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {((route === '/' && showCharts) || route === '/analytics') && (
              <>
                <LivingSankey
                  all={all}
                  now={now}
                  activeDepartment={route === '/' ? q.department : undefined}
                  activeHealth={route === '/' ? q.health : undefined}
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
                    all={all}
                    now={now}
                    activeDepartment={route === '/' ? q.department : undefined}
                    activeHealth={route === '/' ? q.health : undefined}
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
                board={board}
                q={q}
                change={update}
                clear={clear}
                open={open}
                now={now}
                selected={selection}
                activity={route === '/activity'}
                role={user.role}
                navigate={navigate}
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
          </motion.div>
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
