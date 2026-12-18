import {
  useState,
  useEffect,
  useMemo,
  useRef,
  useLayoutEffect,
  type CSSProperties,
} from 'react'
import {
  Layers,
  RefreshCw,
  Clock3,
  TriangleAlert,
  CirclePause,
  CircleCheck,
  Check,
  X,
  History,
  List,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Maximize2,
  Plus,
  ArrowUp,
  RotateCcw,
} from 'lucide-react'
import { line, curveMonotoneX } from 'd3-shape'
import {
  current,
  departments,
  day,
  stages,
  categories,
  type Project,
  type Gate,
} from './domain'
import {
  date,
  searchable,
  matchesHealth,
  rejections,
  type Query,
  type Filter,
} from './metrics'
import { Artwork, Modal, icons } from './ui'
import {
  activityRow,
  checkpointDetails,
  elapsed,
  relative,
  streamEvents,
  streamLabel,
  compactStream,
  type ActivityEvent,
  type ActivityRow,
} from './activityData'
import './activity.css'

type Inspect = (
  p: Project,
  full?: boolean,
  item?: number,
  version?: number,
) => void
type Props = {
  projects: Project[]
  now: number
  profile: string
  warning: string
  refresh: () => void
  inspect: Inspect
  q: Query
  change: Filter
  create?: () => void
}
const tabs = ['Action Required', 'Project Register', 'Timeline']
const names = ['Active', 'In review', 'Overdue', 'On hold', 'Completed']
const tones = ['#52e8f6', '#ffca60', '#ff8387', '#c39aff', '#62f6a8']
const deptColors: Record<string, string> = {
  Quality: '#ffce58',
  Design: '#be93ff',
  Arabic: '#61cfff',
  Production: '#69f4b0',
  Supplier: '#ff9b77',
  Marketing: '#c9f86a',
  Procurement: '#8eddda',
}
const tint = (color: string) => ({ '--ac-tint': color }) as CSSProperties
const kinds = ['All', 'Approvals', 'Rejections', 'Uploads', 'Requests', 'Other']
const eventColors: Record<string, string> = {
  Approvals: tones[4],
  Rejections: tones[2],
  Uploads: tones[3],
  Requests: tones[1],
  Other: tones[0],
}
const priority = (p: Project) =>
  p.workflow?.priority || (p.urgent ? 'Urgent' : 'Normal')
const versionName = (n: number) => 'V' + String(n).padStart(2, '0')
function useClock(snapshot: number, refresh: () => void) {
  const latest = useRef(refresh)
  const [online, setOnline] = useState(navigator.onLine)
  const [now, tick] = useState(snapshot)
  useLayoutEffect(() => {
    latest.current = refresh
  })
  useEffect(() => {
    const start = Date.now()
    tick(snapshot)
    const t = setInterval(() => tick(snapshot + Date.now() - start), 1000)
    return () => clearInterval(t)
  }, [snapshot])
  useEffect(() => {
    let done = false,
      busy = false
    let timer: number
    async function poll() {
      if (done || busy) return
      clearTimeout(timer)
      setOnline(navigator.onLine)
      if (!document.hidden && navigator.onLine) {
        busy = true
        try {
          await latest.current()
        } finally {
          busy = false
        }
      }
      if (!done) timer = window.setTimeout(poll, 5000)
    }
    poll()
    window.addEventListener('online', poll)
    window.addEventListener('offline', poll)
    document.addEventListener('visibilitychange', poll)
    return () => {
      done = true
      clearTimeout(timer)
      window.removeEventListener('online', poll)
      window.removeEventListener('offline', poll)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [])
  return { now, online }
}
function Spark({
  list,
  now,
  completed,
}: {
  list: ActivityRow[]
  now: number
  completed: boolean
}) {
  const points = Array(10).fill(0)
  for (const { p } of list) {
    const days = Math.floor(
      (now - (completed ? p.closed! : p.registered)) / day,
    )
    if (days >= 0 && days < 10) points[9 - days]++
  }
  const max = Math.max(...points, 1)
  const path = line<number>()
    .x((_, i) => i * 10)
    .y((v) => 30 - (26 * v) / max)
    .curve(curveMonotoneX)(points)!
  return (
    <svg
      viewBox="0 0 90 34"
      role="img"
      aria-label={`Last ten days by ${completed ? 'closure' : 'registration'} date: ${points.join(', ')}`}
    >
      <path d={path + ' L90 34 H0 Z'} fill="currentColor" opacity=".10" />
      <path
        d={path}
        stroke="currentColor"
        fill="none"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  )
}
function Task({
  row,
  dept,
  now,
  inspect,
  menu,
  flash,
}: {
  row: ActivityRow
  dept: string
  now: number
  inspect: Inspect
  menu: () => void
  flash: boolean
}) {
  const { p, pending, status } = row
  const action = pending.find((a) => a.gate.owner === dept) || pending[0]
  const item = action?.item || p.items[0],
    idx = p.items.indexOf(item),
    v = current(item)
  const gate = action?.gate
  const fixing = gate && gate === v?.correction
  const label = !gate
    ? status
    : fixing
      ? 'Revision awaited'
      : status === 'Sign-off'
        ? p.signed
          ? 'Send approval'
          : 'Final sign-off'
        : !v
          ? 'Artwork awaited'
          : gate.owner + ' review'
  const due = gate ? Math.min(p.deadline, gate.due) : p.deadline
  const age = now - (gate?.start ?? p.registered)
  const ageColor = !row.active
    ? 'var(--text-secondary)'
    : due < now
      ? tones[2]
      : due <= now + day
        ? tones[1]
        : tones[4]
  const hint = gate
    ? date(due) +
      ' · ' +
      elapsed(Math.abs(due - now)) +
      (due < now ? ' overdue' : ' remaining')
    : 'Registered ' + date(p.registered)
  const checks: Gate[] = [...(v?.gates || [])]
  if (v?.correction) checks.push(v.correction)
  if (gate && !checks.includes(gate)) checks.push(gate)
  return (
    <div
      className={'ac-task' + (flash ? ' ac-flash' : '')}
      style={tint(gate ? deptColors[gate.owner] : tones[4])}
    >
      <button
        className="ac-project"
        onClick={() => inspect(p, false, idx)}
        aria-label={'Inspect ' + p.title}
        title={p.title + ' · ' + item.name}
      >
        <Artwork project={p} proof={v} />
        <span>
          <b>{p.title}</b>
          <small>
            {p.workflow?.packSize && !p.title.includes(p.workflow.packSize)
              ? p.workflow.packSize + ' · '
              : ''}
            {v ? v.type + ' · ' + versionName(item.versions.length) : item.name}
          </small>
        </span>
      </button>
      <button
        className="ac-next"
        onClick={() => inspect(p, true, idx)}
        title={hint}
      >
        <span>
          <b>{label}</b>
          <small>
            {gate
              ? gate.owner +
                (pending.length > 1
                  ? ' + ' + (pending.length - 1) + ' pending'
                  : '')
              : p.sku}
          </small>
        </span>
      </button>
      <div className="ac-checks">
        {checks.map((g, i) => {
          const detail = checkpointDetails(p, g, idx, item.versions.length, now)
          const state =
            g.status === 'Pending' && v?.correction === g
              ? 'Revision'
              : g.status
          return (
            <button
              key={i}
              data-status={state}
              data-tip={detail}
              aria-label={detail}
              onClick={() =>
                inspect(p, true, idx, item.versions.length || undefined)
              }
            >
              <i>
                {state === 'Approved' ? (
                  <Check size={13} />
                ) : state === 'Rejected' ? (
                  <X size={13} />
                ) : state === 'Revision' ? (
                  <RotateCcw size={12} />
                ) : null}
              </i>
              <small>
                {g.owner === 'Production'
                  ? 'Prod.'
                  : g.owner === 'Procurement'
                    ? 'Proc.'
                    : g.owner === 'Marketing'
                      ? 'Mktg.'
                      : g.owner === 'Supplier'
                        ? 'Supp.'
                        : g.owner}
              </small>
            </button>
          )
        })}
        {!checks.length && <small>No review yet</small>}
      </div>
      <div className="ac-age" tabIndex={0} aria-label={hint} data-tip={hint}>
        <b style={tint(ageColor)}>
          {elapsed(p.closed ? p.closed - p.registered : age)}
        </b>
        <small>
          {gate ? 'Stage age' : p.closed ? 'Total time' : 'Project age'}
        </small>
      </div>
      <button
        className="ac-more"
        aria-label={'Actions for ' + p.title}
        onClick={menu}
      >
        <Ellipsis size={17} />
      </button>
    </div>
  )
}

function streamColor({ type, title }: ActivityEvent) {
  if (
    title === 'Ticket closed' ||
    title.startsWith('Proof') ||
    type === 'Requests'
  )
    return eventColors.Other
  return eventColors[type]
}

function Stream({
  events,
  now,
  read,
  mark,
  view,
  expand,
  synced,
}: {
  events: ActivityEvent[]
  now: number
  read: (e: ActivityEvent) => boolean
  mark: () => void
  view: (e: ActivityEvent) => void
  expand: () => void
  synced: boolean
}) {
  const list = useRef<HTMLDivElement>(null)
  const [anchor, hold] = useState('')
  const cut = anchor
    ? Math.max(
        0,
        events.findIndex((a) => a.key === anchor),
      )
    : 0
  function resume() {
    hold('')
    if (list.current) list.current.scrollTop = 0
  }
  return (
    <div className="ac-panel ac-feed">
      <div className="ac-line">
        <h3>Activity Stream</h3>
        <small
          className="ac-sync"
          data-ok={synced}
          title="Checks for updates every 5 seconds while visible"
        >
          {synced ? 'Live' : 'Paused'}
        </small>
        <button aria-label="Expand activity stream" onClick={expand}>
          <Maximize2 size={16} />
        </button>
      </div>
      {cut > 0 && (
        <button className="ac-new" onClick={resume}>
          <ArrowUp size={14} />
          {cut} new {cut === 1 ? 'activity' : 'activities'}
        </button>
      )}
      <div
        className="ac-feed-list"
        ref={list}
        onScroll={(e) => {
          if (e.currentTarget.scrollTop <= 1) hold('')
          else if (!anchor) hold(events[0]?.key || '')
        }}
      >
        {events.slice(cut, cut + 80).map((a) => (
          <button
            key={a.key}
            className="ac-event"
            data-read={read(a)}
            onClick={() => view(a)}
            style={tint(streamColor(a))}
            title={[
              streamLabel(a),
              a.e.label,
              a.p.title,
              a.e.operator,
              date(a.e.at),
              'Logged ' + date(a.e.recorded),
            ].join('\n')}
          >
            <i />
            <span>{streamLabel(a)}</span>
            <time>{relative(now - a.e.recorded)}</time>
          </button>
        ))}
        {!events.length && <p>No matching activity</p>}
      </div>
      <div className="ac-feed-foot">
        <button onClick={mark}>
          <Check size={14} />
          Mark all as read
        </button>
        <button onClick={expand}>
          View all <ChevronRight size={14} />
        </button>
      </div>
    </div>
  )
}
function Pages({
  page,
  count,
  size,
  go,
}: {
  page: number
  count: number
  size: number
  go: (n: number) => void
}) {
  const pages = Math.max(1, Math.ceil(count / size))
  const first = Math.max(0, Math.min(page - 1, pages - 3))
  return (
    <div className="ac-pages">
      <small>
        {count
          ? 'Showing ' +
            (page * size + 1) +
            '–' +
            Math.min((page + 1) * size, count) +
            ' of ' +
            count
          : '0 results'}
      </small>
      <button
        disabled={!page}
        onClick={() => go(page - 1)}
        aria-label="Previous page"
      >
        <ChevronLeft size={16} />
      </button>
      {Array.from({ length: Math.min(3, pages) }, (_, i) => first + i).map(
        (i) => (
          <button
            key={i}
            aria-current={page === i ? 'page' : undefined}
            onClick={() => go(i)}
          >
            {i + 1}
          </button>
        ),
      )}
      <button
        disabled={page + 1 >= pages}
        onClick={() => go(page + 1)}
        aria-label="Next page"
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}

export default function ActivityPage({
  projects,
  now: snapshot,
  profile,
  warning,
  refresh,
  inspect,
  q,
  change,
  create,
}: Props) {
  const { now, online } = useClock(snapshot, refresh)
  const synced = online && !warning && now - snapshot < 16000
  const rows = useMemo(() => projects.map(activityRow), [projects])
  const events = useMemo(() => streamEvents(projects), [projects])
  const [page, go] = useState(0),
    [size, resize] = useState(8)
  const [more, toggle] = useState(false)
  const [tip, setTip] = useState<{ left: number; top: number; text: string }>()
  function showTip(target: EventTarget) {
    const el =
      target instanceof Element
        ? target.closest<HTMLElement>('[data-tip]')
        : null
    if (!el?.dataset.tip) return
    const rect = el.getBoundingClientRect()
    setTip({
      left: Math.max(
        8,
        Math.min(innerWidth - 244, rect.left + rect.width / 2 - 118),
      ),
      top:
        rect.bottom + 190 < innerHeight
          ? rect.bottom + 6
          : Math.max(4, rect.top - 186),
      text: el.dataset.tip,
    })
  }
  const [menu, options] = useState<Project>()
  const [copyMessage, feedback] = useState('')
  const [kind, filterKind] = useState('All')
  const [term, find] = useState('')
  const [historyId, historyFor] = useState('')
  const [sort, order] = useState('Priority')
  const [limit, markAll] = useState(
    () => Number(localStorage['activity-seen-' + profile]) || 0,
  )
  const [seen, mark] = useState<Set<string>>(
    () => new Set(JSON.parse(localStorage['activity-read-' + profile] || '[]')),
  )
  const [entry] = useState(snapshot)
  const container = useRef<HTMLDivElement>(null)
  const taskList = useRef<HTMLDivElement>(null)
  const opened = useRef('')
  useEffect(() => {
    const p = projects.find((p) => p.id === q.project)
    if (p && opened.current !== p.id) {
      opened.current = p.id
      inspect(p, true)
    }
  }, [projects, q.project, inspect])
  useLayoutEffect(() => {
    const node = container.current!
    let raf = 0
    const measure = () => {
      const h =
        window.innerHeight -
        node.getBoundingClientRect().top -
        window.scrollY -
        28
      const wide = node.clientWidth >= 960
      const nextHeight = wide ? Math.max(564, h) + 'px' : 'auto'
      if (node.style.getPropertyValue('--ac-height') !== nextHeight) {
        node.style.setProperty('--ac-height', nextHeight)
      }
      // Fit whole rows after filter chips or toolbar controls wrap.
      const available = taskList.current?.clientHeight ?? 0
      const nextSize = wide
        ? Math.min(16, Math.max(1, Math.floor((available + 7) / 63)))
        : 8
      resize((prev) => (prev === nextSize ? prev : nextSize))
    }
    const schedule = () => {
      window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(measure)
    }
    measure()
    const observer = new ResizeObserver(schedule)
    observer.observe(node)
    if (taskList.current) observer.observe(taskList.current)
    window.addEventListener('resize', schedule)
    return () => {
      window.cancelAnimationFrame(raf)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [])
  const dept = q.department || ''
  const tab =
    q.tab ||
    (['Closed', 'On hold', 'Cancelled'].includes(q.stage) ? tabs[1] : tabs[0])
  const timeline = tab === tabs[2]
  const update = (fields: Query) => {
    go(0)
    change(fields)
  }
  const switchTab = (next: string) => {
    find('')
    filterKind('All')
    historyFor('')
    update({ tab: next, stage: '', health: '', kpi: '', project: '' })
  }
  const pickDept = (name: string) => {
    historyFor('')
    update({ department: dept === name ? '' : name })
  }
  const clear = () => {
    switchTabState()
    update(Object.fromEntries(Object.keys(q).map((k) => [k, ''])))
  }
  function switchTabState() {
    find('')
    filterKind('All')
    historyFor('')
    order('Priority')
  }
  const base = useMemo(
    () =>
      rows.filter(
        ({ p }) =>
          (!q.category || p.category === q.category) &&
          (!q.brand || p.brand === q.brand) &&
          (!q.company || p.company === q.company) &&
          (!q.priority || priority(p) === q.priority) &&
          (!q.search || searchable(p, q.search)),
      ),
    [rows, q],
  )
  const queue = departments
    .map((name) => {
      const actions = base.flatMap((r) =>
        r.pending.filter((a) => a.gate.owner === name),
      )
      return {
        name,
        total: actions.length,
        late: actions.filter((a) => a.gate.due < now).length,
      }
    })
    .sort((a, b) => b.total - a.total)
  const focused = base.filter(
    (r) => !dept || r.owners.has(dept as Gate['owner']),
  )
  const active = focused.filter(
    (r) => r.active && (!dept || r.pending.some((a) => a.gate.owner === dept)),
  )
  const cards = [
    active,
    active.filter((r) => r.status === 'In review'),
    active.filter((r) =>
      dept
        ? r.pending.some((a) => a.gate.owner === dept && a.gate.due < now)
        : r.due < now,
    ),
    focused.filter((r) => r.status === 'On hold'),
    focused.filter((r) => r.status === 'Closed'),
  ]
  const currentCard = names.indexOf(q.kpi)
  const scope =
    currentCard >= 0
      ? cards[currentCard]
      : tab === tabs[0] && q.health !== 'Rework'
        ? active
        : focused
  const filtered = scope.filter(
    (r) =>
      (!q.stage || r.status === q.stage) &&
      (!q.yourTurn || r.pending.some((a) => a.gate.owner === 'Marketing')) &&
      (!q.health ||
        (q.health === 'Rework' ? rejections([r.p]) : r.pending).some(
          (a) =>
            (!dept || a.gate.owner === dept) && matchesHealth(a, q.health, now),
        )),
  )
  const sorted = [...filtered].sort((a, b) => {
    if (sort === 'Newest' || (tab === tabs[1] && sort === 'Priority'))
      return b.p.registered - a.p.registered
    if (sort === 'Oldest') return a.p.registered - b.p.registered
    if (sort === 'Deadline') return a.due - b.due
    return (
      Number(b.due < now) - Number(a.due < now) ||
      Number(b.p.urgent) - Number(a.p.urgent) ||
      a.due - b.due
    )
  })
  const feed = useMemo(() => {
    const ids = new Set(base.map((r) => r.p.id))
    return events.filter(
      (a) => ids.has(a.p.id) && (!dept || a.owners.includes(dept)),
    )
  }, [events, base, dept])
  const notifications = useMemo(() => compactStream(feed), [feed])
  const history = !timeline
    ? []
    : (historyId ? events : feed).filter(
        (a) =>
          (!historyId || a.p.id === historyId) &&
          (kind === 'All' || a.type === kind) &&
          (!term ||
            [a.p.title, a.p.sku, a.e.operator, a.e.label]
              .join(' ')
              .toLowerCase()
              .includes(term.toLowerCase())),
      )
  const total = timeline ? history.length : sorted.length
  const index = Math.max(0, Math.min(page, Math.ceil(total / size) - 1))
  const begin = index * size
  function view(a: ActivityEvent) {
    const next = new Set([...seen, a.key].slice(-500))
    mark(next)
    localStorage['activity-read-' + profile] = JSON.stringify([...next])
    inspect(a.p, true, a.e.item, a.e.version)
  }
  function read(a: ActivityEvent) {
    return a.e.recorded <= limit || seen.has(a.key)
  }
  function markRead() {
    const at = events[0]?.e.recorded || snapshot
    markAll(at)
    mark(new Set())
    localStorage['activity-seen-' + profile] = String(at)
    localStorage.removeItem('activity-read-' + profile)
  }
  const recent = new Set(
    events
      .filter((a) => a.e.recorded > entry && now - a.e.recorded < 6500)
      .map((a) => a.p.id),
  )
  const customFilters = [
    'category',
    'brand',
    'company',
    'priority',
    'search',
    'stage',
    'health',
    'yourTurn',
  ].filter((key) => q[key])
  const historyProject = projects.find((p) => p.id === historyId)
  const values = (key: 'company' | 'brand') =>
    Array.from(new Set(projects.map((p) => p[key]).filter(Boolean))).sort()
  function selectFilter(key: string, label: string, items: readonly string[]) {
    return (
      <select
        aria-label={label}
        value={q[key] || ''}
        onChange={(e) => update({ [key]: e.target.value })}
      >
        <option value="">{label}</option>
        {items.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    )
  }
  return (
    <div className="ac-page">
      <div className="ac-title">
        <div>
          <h2>Activity</h2>
          <small>Your artwork operations, in motion.</small>
        </div>
        <button
          title={'Last successful sync · ' + date(snapshot)}
          onClick={refresh}
          data-ok={synced}
        >
          <i />
          {synced ? 'Updated ' : 'Last sync '}
          {now - snapshot < 1000
            ? 'just now'
            : relative(now - snapshot) + ' ago'}
          <RefreshCw size={14} />
        </button>
        {create && (
          <button className="primary" onClick={create}>
            <Plus size={16} />
            New project
          </button>
        )}
      </div>
      <div className="ac-kpis">
        {names.map((name, i) => {
          const Icon = [
            Layers,
            Clock3,
            TriangleAlert,
            CirclePause,
            CircleCheck,
          ][i]
          return (
            <button
              key={name}
              style={tint(tones[i])}
              aria-pressed={q.kpi === name}
              onClick={() => {
                switchTabState()
                update({
                  kpi: q.kpi === name ? '' : name,
                  tab: q.kpi === name || i < 3 ? tabs[0] : tabs[1],
                  stage: '',
                  health: '',
                  project: '',
                })
              }}
            >
              <i>
                <Icon />
              </i>
              <span>
                <b>{cards[i].length}</b>
                {name}
              </span>
              <Spark list={cards[i]} now={now} completed={i === 4} />
            </button>
          )
        })}
      </div>
      <div className="ac-layout" ref={container}>
        <div className="ac-panel ac-main">
          <div className="ac-tabs">
            {tabs.map((t, i) => {
              const Icon = [CircleCheck, List, History][i]
              return (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => switchTab(t)}
                >
                  <Icon size={17} />
                  {t}
                </button>
              )
            })}
          </div>
          <div className="ac-line ac-tools">
            <h3>
              {timeline
                ? 'Activity history'
                : tab === tabs[1]
                  ? 'Project Register'
                  : 'Current Tasks'}{' '}
              <small>{total}</small>
            </h3>
            {timeline ? (
              <>
                <input
                  type="search"
                  aria-label="Search activity"
                  placeholder="Search activity"
                  value={term}
                  onChange={(e) => {
                    find(e.target.value)
                    go(0)
                  }}
                />
                <select
                  aria-label="Event type"
                  value={kind}
                  onChange={(e) => {
                    filterKind(e.target.value)
                    go(0)
                  }}
                >
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </>
            ) : (
              <>
                {selectFilter('department', 'Department', departments)}
                <select
                  aria-label="Sort projects"
                  value={sort}
                  onChange={(e) => {
                    order(e.target.value)
                    go(0)
                  }}
                >
                  {['Priority', 'Newest', 'Oldest', 'Deadline'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </>
            )}
            <button
              title="More filters"
              aria-expanded={more}
              onClick={() => toggle(!more)}
            >
              <SlidersHorizontal size={16} />
            </button>
          </div>
          {more && (
            <div className="ac-filters">
              <input
                type="search"
                value={q.search || ''}
                placeholder="Find project or SKU"
                aria-label="Find project or SKU"
                onChange={(e) => update({ search: e.target.value })}
              />
              {selectFilter('company', 'Company', values('company'))}
              {selectFilter('brand', 'Brand', values('brand'))}
              {selectFilter('category', 'Category', categories)}
              {selectFilter('priority', 'Priority level', [
                'Normal',
                'High',
                'Urgent',
              ])}
              {tab === tabs[1] &&
                selectFilter('stage', 'Stage', [
                  ...stages,
                  'Closed',
                  'On hold',
                  'Cancelled',
                ])}
            </div>
          )}
          {(customFilters.length > 0 || historyId || dept || q.kpi) && (
            <div className="ac-chips">
              {historyProject && (
                <button onClick={() => historyFor('')}>
                  {historyProject.title} ×
                </button>
              )}
              {[...customFilters, 'department', 'kpi']
                .filter((k) => q[k])
                .map((k) => (
                  <button key={k} onClick={() => update({ [k]: '' })}>
                    {k === 'yourTurn' ? 'Your turn' : q[k]} ×
                  </button>
                ))}
              <button onClick={clear}>Clear all</button>
            </div>
          )}
          {tip && (
            <div
              role="tooltip"
              className="ac-tip"
              style={{ top: tip.top, left: tip.left }}
            >
              {tip.text}
            </div>
          )}
          <div
            ref={taskList}
            className="ac-list"
            onMouseOver={(e) => showTip(e.target)}
            onFocus={(e) => showTip(e.target)}
            onBlur={() => setTip(undefined)}
            onMouseOut={() => setTip(undefined)}
            onScroll={() => setTip(undefined)}
            onClick={() => setTip(undefined)}
            style={{ '--rows': size } as CSSProperties}
          >
            {!total && (
              <div className="ac-empty">
                No matching {timeline ? 'activity' : 'projects'}
                <button onClick={clear}>Reset filters</button>
              </div>
            )}
            {timeline
              ? history.slice(begin, begin + size).map((a) => (
                  <button
                    key={a.key}
                    className="ac-history"
                    style={tint(eventColors[a.type])}
                    title={a.e.label}
                    onClick={() => view(a)}
                  >
                    <i />
                    <span>
                      <b>{a.e.label}</b>
                      <small>
                        {a.p.title}{' '}
                        {a.e.version && ' · ' + versionName(a.e.version)} ·{' '}
                        {a.e.operator}
                      </small>
                    </span>
                    <time title={'Recorded ' + date(a.e.recorded)}>
                      {date(a.e.at)}
                    </time>
                  </button>
                ))
              : sorted.slice(begin, begin + size).map((row) => (
                  <Task
                    key={row.p.id}
                    row={row}
                    dept={dept}
                    inspect={inspect}
                    now={now}
                    flash={recent.has(row.p.id)}
                    menu={() => {
                      feedback('')
                      options(row.p)
                    }}
                  />
                ))}
          </div>
          <Pages page={index} count={total} size={size} go={go} />
        </div>
        <div className="ac-side">
          <div className="ac-panel ac-queue">
            <div className="ac-line">
              <h3>Department Queue</h3>
              {dept && <button onClick={() => pickDept(dept)}>Reset</button>}
            </div>
            <div>
              {queue.map(({ name, total, late }) => {
                const Icon = icons[name]
                return (
                  <button
                    key={name}
                    style={tint(deptColors[name])}
                    aria-pressed={dept === name}
                    onClick={() => pickDept(name)}
                  >
                    <i>
                      <Icon size={17} />
                    </i>
                    <span>
                      <b>{name}</b>
                      <small>
                        {total} pending{late > 0 && <em> · {late} overdue</em>}
                      </small>
                      <u>
                        <i
                          style={{
                            width:
                              (100 * total) / Math.max(1, queue[0].total) + '%',
                          }}
                        />
                      </u>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
          <Stream
            key={JSON.stringify([
              dept,
              q.category,
              q.brand,
              q.company,
              q.search,
              q.priority,
            ])}
            events={notifications}
            now={now}
            synced={synced}
            read={read}
            mark={markRead}
            view={view}
            expand={() => switchTab(tabs[2])}
          />
        </div>
      </div>
      {menu && (
        <Modal title={menu.title} close={() => options(undefined)}>
          <div className="ac-options">
            <button
              onClick={() => {
                options(undefined)
                inspect(menu)
              }}
            >
              View artwork
            </button>
            <button
              onClick={() => {
                options(undefined)
                inspect(menu, true)
              }}
            >
              Open Project X-Ray
            </button>
            {menu.items.map(
              (item, i) =>
                item.versions.length > 0 && (
                  <div key={i}>
                    <strong>{item.name} · Version history</strong>
                    {item.versions.map((v, j) => (
                      <button
                        key={j}
                        onClick={() => {
                          options(undefined)
                          inspect(menu, true, i, j + 1)
                        }}
                      >
                        {versionName(j + 1)} · {v.type} · {date(v.at)}
                      </button>
                    ))}
                  </div>
                ),
            )}
            <button
              onClick={() => {
                switchTab(tabs[2])
                historyFor(menu.id)
                options(undefined)
              }}
            >
              View activity history
            </button>
            <button
              onClick={async () => {
                const link = new URL(location.href)
                link.search = ''
                link.searchParams.set('project', menu.id)
                try {
                  await navigator.clipboard.writeText(link.href)
                  feedback('Link copied')
                } catch {
                  feedback(link.href)
                }
              }}
            >
              Copy project link
            </button>
            <small role="status">{copyMessage}</small>
          </div>
        </Modal>
      )}
    </div>
  )
}
