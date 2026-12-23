import {productLabel} from './productMatch.ts'
import { memo, useMemo, useState, useRef, useEffect } from 'react'
import {
  CircleCheck,
  Clock3,
  CircleX,
  CircleMinus,
  Maximize2,
  Minimize2,
  AlertTriangle,
  Flame,
  UserCheck,
  Ellipsis,
  Plus,
  Funnel,
  ArrowUpRight,
  Search,
  X,
} from 'lucide-react'
import {
  actions,
  day,
  hour,
  complete,
  current,
  departments,
  stage,
  stages,
  type Project,
  type Gate,
  type User,
} from './domain'
import {
  date,
  duration,
  matchesHealth,
  type Query,
  type Filter,
} from './metrics'
import { Artwork } from './ProofViewer'
import { Empty, Tabs } from './ui'
export function Status({ gate }: { gate?: Gate }) {
  const Icon =
    gate?.status === 'Pending'
      ? Clock3
      : gate?.status === 'Approved'
        ? CircleCheck
        : gate?.status === 'Rejected'
          ? CircleX
          : CircleMinus
  return (
    <Icon
      size={14}
      className={gate?.status || 'Cancelled'}
      aria-label={gate?.status || 'Not applicable'}
    />
  )
}
export type Open = (p: Project, full?: boolean) => void
function deadlineInfo(deadline: number, now: number) {
  const diff = deadline - now
  if (diff < 0) {
    const abs = -diff
    const amount =
      abs > 48 * hour
        ? duration(abs)
        : Math.max(1, Math.ceil(abs / hour)) + 'h'
    return { label: `${amount} past due`, bad: true, warn: false }
  }
  if (diff < day) {
    return { label: 'Due today', bad: false, warn: true }
  }
  const days = Math.ceil(diff / day)
  return { label: `Due in ${duration(diff)}`, bad: false, warn: days <= 2 }
}

const Card = memo(function Card({
  p,
  open,
  now,
  role,
  selected,
  department,
  health,
}: {
  p: Project
  open: Open
  now: number
  role?: User['role']
  selected: boolean
  department: string
  health: string
}) {
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const pending = actions(p)
  const blocker =
    pending.find(
      (a) =>
        (!department || department === a.gate.owner) &&
        matchesHealth(a, health, now),
    ) ?? pending[0]
  const item = blocker?.item ?? p.items[0],
    v = current(item)
  const [menu, options] = useState(false)
  const late = blocker && blocker.gate.due < now
  const due = !p.closed && !p.state ? deadlineInfo(p.deadline, now) : null
  const primaryGates = departments.slice(0, 4).map((o) => ({
    owner: o,
    gate: v?.gates.find((g) => g.owner === o),
  }))
  return (
    <div
      className="cardShell"
      onKeyDown={(e) => {
        if (e.key === 'Escape') options(false)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) options(false)
      }}
    >
      <div
        data-late={!!late}
        className={'card ' + (selected ? 'selected' : '')}
        onClick={(e) => {
          options(false)
          window.clearTimeout(timer.current)
          if (e.detail === 0 || matchMedia('(pointer: coarse)').matches)
            open(p, e.shiftKey)
          else if (e.detail === 1)
            timer.current = window.setTimeout(() => open(p), 210)
        }}
        onDoubleClick={() => {
          window.clearTimeout(timer.current)
          open(p, true)
        }}
      >
        <div className="row">
          <Artwork project={p} proof={v} zoomable={false} />
          <button type="button" className="identity" aria-label={'Inspect '+p.title}>
            <strong>{p.title}</strong>
            <small className="sku">
              {productLabel(p)}
              {v && <b>V{String(item.versions.length).padStart(2, '0')}</b>}
            </small>
            <small>
              {item.name}
              {v ? ' · ' + v.type : ''}
              {due ? ' · ' : ''}
              {due && (
                <span
                  className={
                    'card-due ' + (due.bad ? 'bad' : due.warn ? 'Pending' : '')
                  }
                >
                  {due.label}
                </span>
              )}
            </small>
          </button>
        </div>
        {p.items.length > 1 && (
          <small>
            {p.items.filter(complete).length}/{p.items.length} deliverables
            approved
          </small>
        )}
        {blocker && (
          <span className="deadline" title={'Due ' + date(blocker.gate.due)}>
            <i
              style={{
                width:
                  Math.min(
                    100,
                    Math.max(
                      0,
                      ((now - blocker.gate.start) /
                        Math.max(1, blocker.gate.due - blocker.gate.start)) *
                        100,
                    ),
                  ) + '%',
                background: late
                  ? 'var(--rejected)'
                  : blocker.gate.due - now <= 86400000
                    ? 'var(--champagne)'
                    : 'var(--approved)',
              }}
            />
          </span>
        )}
        <div className="row between">
          <div className="gates-wrap">
            <div className="gates">
              {primaryGates.map(({ owner: o, gate: g }) => (
                <span key={o}>
                  <Status gate={g} />
                </span>
              ))}
            </div>
            <div className="gate-popover" role="tooltip">
              <strong>Approval gates</strong>
              {primaryGates.map(({ owner: o, gate: g }) => {
                const gateLate = g?.status === 'Pending' && g.due < now
                return (
                  <div key={o} className="gate-popover-row">
                    <span>{o}</span>
                    <span
                      className={gateLate ? 'bad' : g?.status || 'Cancelled'}
                    >
                      {g
                        ? g.status === 'Pending'
                          ? `Pending · ${duration(now - g.start)}${gateLate ? ' late' : ''}`
                          : g.status
                        : 'Not required'}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
          {role === 'Marketing' && blocker?.gate.owner === 'Marketing' && (
            <span className="your-turn">Your turn</span>
          )}
          {p.urgent && <small className="bad">High priority</small>}
          {blocker ? (
            <small className={late ? 'bad' : ''}>
              {blocker.gate.owner}
              {pending.length > 1 ? ' +' + (pending.length - 1) : ''} ·{' '}
              {duration(now - blocker.gate.start)}
              {late ? ' · Late' : ''}
            </small>
          ) : (
            <small>
              {stage(p)} · {date(p.closed, true)}
            </small>
          )}
        </div>
      </div>
      <button
        className="quick"
        aria-label={'Actions for ' + p.title}
        aria-expanded={menu}
        onClick={() => options(!menu)}
      >
        <Ellipsis size={16} />
      </button>
      {menu && (
        <div className="quickMenu">
          <button
            onClick={() => {
              options(false)
              open(p)
            }}
          >
            Inspect
          </button>
          <button
            onClick={() => {
              options(false)
              open(p, true)
            }}
          >
            Full project
          </button>
        </div>
      )}
    </div>
  )
})
function projectSummary(
  p: Project,
  now: number,
  department?: string,
  health?: string,
) {
  const pending = actions(p)
  const blocker =
    pending.find(
      (a) =>
        (!department || department === a.gate.owner) &&
        matchesHealth(a, health || '', now),
    ) ?? pending[0]
  const item = blocker?.item ?? p.items[0]
  const v = current(item)
  const late = !!(blocker && blocker.gate.due < now)
  const overdueMs = pending.reduce(
    (max, a) => Math.max(max, now - a.gate.due),
    0,
  )
  const waitMs = pending.reduce(
    (max, a) => Math.max(max, now - a.gate.start),
    0,
  )
  return { pending, blocker, item, v, late, overdueMs, waitMs }
}

const ListRow = memo(function ListRow({
  p,
  open,
  now,
  isSelected,
  department,
  health,
  role,
}: {
  p: Project
  open: Open
  now: number
  isSelected: boolean
  department?: string
  health?: string
  role?: User['role']
}) {
  const { pending, blocker, item, v, late } = projectSummary(
    p,
    now,
    department,
    health,
  )
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const s = stage(p)
  const yourTurn = role === 'Marketing' && blocker?.gate.owner === 'Marketing'
  return (
    <div
      className={'card list-row ' + (isSelected ? 'selected' : '')}
      onClick={(e) => {
        window.clearTimeout(timer.current)
        if (e.detail === 0 || matchMedia('(pointer: coarse)').matches)
          open(p, e.shiftKey)
        else if (e.detail === 1)
          timer.current = window.setTimeout(() => open(p), 210)
      }}
      onDoubleClick={() => {
        window.clearTimeout(timer.current)
        open(p, true)
      }}
    >
      <div className="row cell-project">
        <Artwork project={p} proof={v} zoomable={false} />
        <button type="button" className="identity" aria-label={'Inspect '+p.title}>
          <strong>{p.title}</strong>
          <small>
            {[
              productLabel(p),
              item.name +
                (v ? ' · ' + v.type + ' v' + item.versions.length : ''),
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </button>
      </div>
      <div className="cell-stage">
        <span>{s}</span>
        {p.urgent && <small className="bad">High priority</small>}
      </div>
      <div className="cell-owner">
        {blocker ? (
          <>
            <span>
              {blocker.gate.owner}
              {pending.length > 1 ? ' +' + (pending.length - 1) : ''}
            </span>
            {yourTurn && <span className="your-turn">Your turn</span>}
          </>
        ) : (
          <small>{p.closed ? 'Completed' : s}</small>
        )}
      </div>
      <div className="gates cell-gates">
        {departments.slice(0, 4).map((o) => {
          const g = v?.gates.find((g) => g.owner === o)
          return (
            <span key={o} title={o + ' · ' + (g?.status || 'Not applicable')}>
              <Status gate={g} />
            </span>
          )
        })}
      </div>
      <div className="cell-wait">
        {blocker ? (
          <span className={late ? 'bad' : ''}>
            {duration(now - blocker.gate.start)}
            {late ? ' · Late' : ''}
          </span>
        ) : (
          <small>{date(p.closed, true)}</small>
        )}
      </div>
      <div className="cell-deadline">
        <small>{date(p.deadline, true)}</small>
      </div>
    </div>
  )
})

const sortOptions = [
  'Overdue & urgent',
  'Deadline',
  'Longest waiting',
  'Priority',
  'Newest',
  'Oldest',
] as const

export function Board({
  create,
  board,
  q,
  change,
  clear,
  open,
  now,
  selected,
  activity,
  role,
  navigate,
}: {
  create?: () => void
  board: Project[]
  q: Query
  change: Filter
  clear: () => void
  open: Open
  now: number
  selected?: string
  activity: boolean
  role?: User['role']
  navigate?: (to: string) => void
}) {
  const [filtering, toggleFilters] = useState(activity)
  const [sort, setSort] = useState<string>('Newest')
  const [urgentOnly, setUrgentOnly] = useState(false)
  const yourTurnOnly = role === 'Marketing' && q.yourTurn === '1'
  const [expandedBoard, setExpandedBoard] = useState(false)
  const marketing = role === 'Marketing'
  const list =
    activity ||
    q.view === 'List' ||
    ['Closed', 'On hold', 'Cancelled'].includes(q.stage)

  const rows = useMemo(() => {
    const base = board.filter(
      (p) =>
        (!urgentOnly || p.urgent) &&
        (!yourTurnOnly || actions(p).some((a) => a.gate.owner === 'Marketing')),
    )
    const metrics = new Map(
      base.map((p) => [p.id, projectSummary(p, now, q.department, q.health)]),
    )
    return [...base].sort((a, b) => {
      const ma = metrics.get(a.id)!
      const mb = metrics.get(b.id)!
      if (sort === 'Overdue & urgent') {
        return (
          Number(mb.overdueMs > 0) - Number(ma.overdueMs > 0) ||
          mb.overdueMs - ma.overdueMs ||
          Number(b.urgent) - Number(a.urgent) ||
          mb.waitMs - ma.waitMs ||
          a.deadline - b.deadline
        )
      }
      if (sort === 'Longest waiting') {
        return mb.waitMs - ma.waitMs || a.deadline - b.deadline
      }
      if (sort === 'Priority') {
        return (
          Number(b.urgent) - Number(a.urgent) ||
          mb.overdueMs - ma.overdueMs ||
          a.deadline - b.deadline
        )
      }
      if (sort === 'Deadline') {
        return a.deadline - b.deadline || b.registered - a.registered
      }
      if (sort === 'Oldest') {
        return a.registered - b.registered
      }
      return b.registered - a.registered
    })
  }, [board, urgentOnly, yourTurnOnly, sort, now, q.department, q.health])

  const columns = useMemo(
    () =>
      list
        ? []
        : stages.map((s) => {
            const items = rows.filter((p) => stage(p) === s)
            const lateCount = items.filter((p) =>
              actions(p).some((a) => a.gate.due < now),
            ).length
            return { stage: s, items, lateCount }
          }),
    [list, rows, now],
  )

  const chips = ['category', 'department', 'health', 'stage', 'search'].filter(
    (k) => q[k],
  )
  const renderCard = (p: Project) => (
    <Card
      key={p.id}
      p={p}
      open={open}
      now={now}
      selected={selected === p.id}
      department={q.department}
      health={q.health}
      role={role}
    />
  )
  const renderRow = (p: Project) => (
    <ListRow
      key={p.id}
      p={p}
      open={open}
      now={now}
      isSelected={selected === p.id}
      department={q.department}
      health={q.health}
      role={role}
    />
  )

  return (
    <section
      id="board"
      className={'board ' + (expandedBoard ? 'board-expanded' : 'board-fixed')}
    >
      <div className="between row wrap board-head">
        <h2>
          {activity ? 'Activity' : 'Project board'} <small>{rows.length}</small>
        </h2>
        <div className="row wrap tools tools-primary">
          {create && (
            <button
              className="primary newProject"
              aria-label="Create project"
              onClick={create}
            >
              <Plus size={16} />
              New project
            </button>
          )}

          {!activity && (
            <Tabs
              options={['Board', 'List']}
              id="boardView"
              value={list ? 'List' : 'Board'}
              set={(v) =>
                change({
                  view: v,
                  stage:
                    v === 'Board' && !stages.some((s) => s === q.stage)
                      ? ''
                      : q.stage,
                })
              }
            />
          )}
          <button
            type="button"
            className="toggle-chip"
            aria-pressed={expandedBoard}
            onClick={() => setExpandedBoard((v) => !v)}
            title={
              expandedBoard
                ? 'Limit view to 6 projects'
                : 'Show all projects without scrolling inside lanes'
            }
          >
            {expandedBoard ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {expandedBoard ? 'Fixed 6' : 'Show all'}
          </button>
          <button
            type="button"
            aria-expanded={filtering}
            className="filter-button"
            onClick={() => toggleFilters(!filtering)}
          >
            <Funnel size={16} />
            Filter
          </button>
        </div>
      </div>
      <div className="row wrap tools board-bar">
        <label className="search">
          <Search size={15} />
          <input
            placeholder="Search projects"
            value={q.search || ''}
            onChange={(e) => change({ search: e.target.value })}
          />
        </label>
        <button
          type="button"
          className="toggle-chip"
          aria-label="Overdue projects"
          aria-pressed={q.health === 'Overdue'}
          onClick={() =>
            change({ health: q.health === 'Overdue' ? '' : 'Overdue' })
          }
        >
          <AlertTriangle size={14} />
          Overdue
        </button>
        <button
          type="button"
          className="toggle-chip"
          aria-pressed={urgentOnly}
          onClick={() => setUrgentOnly((v) => !v)}
        >
          <Flame size={14} />
          Urgent
        </button>
        {marketing && (
          <button
            type="button"
            className="toggle-chip"
            aria-pressed={yourTurnOnly}
            onClick={() => change({ yourTurn: yourTurnOnly ? '' : '1' })}
          >
            <UserCheck size={14} />
            Your turn
          </button>
        )}
        <select
          aria-label="Sort projects"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          {sortOptions.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {filtering && (
        <div className="filter-fields row wrap">
          <select
            aria-label="Filter by stage"
            value={q.stage || ''}
            onChange={(e) =>
              change({ stage: e.target.value, department: '', health: '' })
            }
          >
            <option value="">All active</option>
            {[...stages, 'Closed', 'On hold', 'Cancelled'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      )}
      {(chips.length > 0 || urgentOnly || yourTurnOnly) && (
        <div className="row wrap chips">
          {chips.map((k) => (
            <button key={k} onClick={() => change({ [k]: '' })}>
              {k === 'health' && q[k] === 'Rework' ? 'Rejection history' : q[k]}{' '}
              <X size={14} />
            </button>
          ))}
          {urgentOnly && (
            <button onClick={() => setUrgentOnly(false)}>
              Urgent <X size={14} />
            </button>
          )}
          {yourTurnOnly && (
            <button onClick={() => change({ yourTurn: '' })}>
              Your turn <X size={14} />
            </button>
          )}
          <button
            onClick={() => {
              setUrgentOnly(false)
              clear()
            }}
          >
            Clear all
          </button>
          {!activity && (
            <a
              href={'/activity' + location.search}
              onClick={(e) => {
                if (
                  navigate &&
                  !e.metaKey &&
                  !e.ctrlKey &&
                  !e.shiftKey &&
                  !e.altKey &&
                  e.button === 0
                ) {
                  e.preventDefault()
                  navigate('/activity' + location.search)
                }
              }}
            >
              Open Activity <ArrowUpRight size={14} />
            </a>
          )}
        </div>
      )}
      {!rows.length ? (
        <Empty>No projects match this view</Empty>
      ) : list ? (
        <div className="list">
          <div className="list-head" aria-hidden="true">
            <span>Project</span>
            <span>Stage</span>
            <span>Blocker</span>
            <span>Gates</span>
            <span className="num">Waiting</span>
            <span className="num">Deadline</span>
          </div>
          <div
            className={
              'list-body' +
              (!expandedBoard && rows.length > 6 ? ' has-more' : '')
            }
          >
            {rows.map(renderRow)}
          </div>
        </div>
      ) : (
        <div className="columns">
          {columns.map(({ stage: s, items, lateCount }, i) => (
            <section key={s}>
              <h3>
                <i className={'dot d' + i} />
                {s}
                {lateCount > 0 && (
                  <span className="lane-late">{lateCount} late</span>
                )}
                <small>{items.length}</small>
              </h3>
              <div
                className={
                  'lane-body' +
                  (!expandedBoard && items.length > 6 ? ' has-more' : '')
                }
              >
                {items.length ? (
                  items.map(renderCard)
                ) : (
                  <small>No projects</small>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  )
}
