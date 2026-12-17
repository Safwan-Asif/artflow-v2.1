import { memo, useMemo, useState } from 'react'
import {
  CircleCheck,
  Clock3,
  CircleX,
  CircleMinus,
  Funnel,
  ArrowUpRight,
  Search,
  X,
  Maximize2,
  Minimize2,
  AlertTriangle,
  Flame,
  UserCheck,
} from 'lucide-react'
import {
  actions,
  complete,
  current,
  day,
  departments,
  hour,
  stage,
  stages,
  type Project,
  type Gate,
  type User,
} from './domain'
import { date, duration, type Query, type Filter } from './metrics'
import { Artwork, Empty, Tabs } from './ui'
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
        (health !== 'Overdue' || a.gate.due < now),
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

function deadlineInfo(deadline: number, now: number) {
  const diff = deadline - now
  if (diff < 0) {
    const abs = -diff
    const amount =
      abs >= day
        ? Math.ceil(abs / day) + 'd'
        : Math.max(1, Math.ceil(abs / hour)) + 'h'
    return { label: `${amount} past due`, bad: true, warn: false }
  }
  if (diff < day) {
    return { label: 'Due today', bad: false, warn: true }
  }
  const days = Math.ceil(diff / day)
  return { label: `Due in ${days}d`, bad: false, warn: days <= 2 }
}

export const Card = memo(function Card({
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
  const yourTurn = role === 'Marketing' && blocker?.gate.owner === 'Marketing'
  const due = !p.closed && !p.state ? deadlineInfo(p.deadline, now) : null
  const primaryGates = departments.slice(0, 4).map((o) => ({
    owner: o,
    gate: v?.gates.find((g) => g.owner === o),
  }))
  return (
    <button
      className={'card ' + (isSelected ? 'selected' : '')}
      onClick={(e) => open(p, e.shiftKey)}
      onDoubleClick={() => open(p, true)}
    >
      <div className="row">
        <Artwork project={p} proof={v} />
        <div className="identity">
          <strong>{p.title}</strong>
          <small>
            {item.name}
            {v ? ' · ' + v.type + ' v' + item.versions.length : ''}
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
        </div>
      </div>
      {p.items.length > 1 && (
        <small>
          {p.items.filter(complete).length}/{p.items.length} deliverables
          approved
        </small>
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
                  <span className={gateLate ? 'bad' : g?.status || 'Cancelled'}>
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
        {yourTurn && <span className="your-turn">Your turn</span>}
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
    </button>
  )
})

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
  const s = stage(p)
  const yourTurn = role === 'Marketing' && blocker?.gate.owner === 'Marketing'
  return (
    <button
      className={'card list-row ' + (isSelected ? 'selected' : '')}
      onClick={(e) => open(p, e.shiftKey)}
      onDoubleClick={() => open(p, true)}
    >
      <div className="row cell-project">
        <Artwork project={p} proof={v} />
        <div className="identity">
          <strong>{p.title}</strong>
          <small>
            {[
              p.sku,
              item.name +
                (v ? ' · ' + v.type + ' v' + item.versions.length : ''),
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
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
    </button>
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
  const [sort, setSort] = useState<string>('Overdue & urgent')
  const [urgentOnly, setUrgentOnly] = useState(false)
  const [expandedBoard, setExpandedBoard] = useState(false)
  const yourTurnOnly = q.yourTurn === '1'
  const marketing = role === 'Marketing'
  const list =
    activity ||
    q.view === 'List' ||
    ['Closed', 'On hold', 'Cancelled'].includes(q.stage)

  const rows = useMemo(() => {
    const base = urgentOnly ? board.filter((p) => p.urgent) : board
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
  }, [board, urgentOnly, sort, now, q.department, q.health])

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
      isSelected={selected === p.id}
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
            className="filter-button"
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
            onClick={() =>
              change({ yourTurn: yourTurnOnly ? '' : '1' })
            }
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
              {q[k]} <X size={14} />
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
