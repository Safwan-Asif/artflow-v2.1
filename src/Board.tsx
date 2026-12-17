import { memo, useState, useRef, useEffect } from 'react'
import {
  CircleCheck,
  Clock3,
  CircleX,
  CircleMinus,
  Ellipsis,
  Plus,
  Funnel,
  ArrowUpRight,
  Search,
  X,
} from 'lucide-react'
import {
  actions,
  complete,
  current,
  departments,
  stage,
  stages,
  type Project,
  type Gate,
} from './domain'
import {
  date,
  duration,
  matchesHealth,
  type Query,
  type Filter,
} from './metrics'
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
const Card = memo(function Card({
  p,
  open,
  now,
  selected,
  department,
  health,
}: {
  p: Project
  open: Open
  now: number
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
      <button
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
          <Artwork project={p} proof={v} />
          <div className="identity">
            <strong>{p.title}</strong>
            <small className="sku">
              {p.sku}
              {v && <b>V{String(item.versions.length).padStart(2, '0')}</b>}
            </small>
            <small>
              {item.name}
              {v ? ' · ' + v.type : ''}
            </small>
          </div>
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
          <div className="gates">
            {departments.slice(0, 4).map((o) => {
              const g = v?.gates.find((g) => g.owner === o)
              return (
                <span
                  key={o}
                  title={o + ' · ' + (g?.status || 'Not applicable')}
                >
                  <Status gate={g} />
                </span>
              )
            })}
          </div>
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
}) {
  const [filtering, toggleFilters] = useState(activity)
  const [sort, setSort] = useState('Newest')
  const list =
    activity ||
    q.view === 'List' ||
    ['Closed', 'On hold', 'Cancelled'].includes(q.stage)
  const rows = [...board].sort((a, b) =>
    sort === 'Newest'
      ? b.registered - a.registered
      : sort === 'Priority'
        ? Number(b.urgent) - Number(a.urgent)
        : sort === 'Deadline'
          ? a.deadline - b.deadline
          : a.registered - b.registered,
  )
  const chips = ['category', 'department', 'health', 'stage', 'search'].filter(
    (k) => q[k],
  )
  const render = (p: Project) => (
    <Card
      key={p.id}
      p={p}
      open={open}
      department={q.department}
      health={q.health}
      now={now}
      selected={selected === p.id}
    />
  )
  return (
    <section id="board" className="board">
      <div className="between row wrap">
        <h2>
          {activity ? 'Activity' : 'Project board'} <small>{rows.length}</small>
        </h2>
        <div className="row wrap tools">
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
            aria-expanded={filtering}
            className="filter-button"
            onClick={() => toggleFilters(!filtering)}
          >
            <Funnel size={17} />
            Filter
          </button>
        </div>
      </div>
      {filtering && (
        <div className="filter-fields row wrap">
          <label className="search">
            <Search size={15} />
            <input
              placeholder="Search projects"
              value={q.search || ''}
              onChange={(e) => change({ search: e.target.value })}
            />
          </label>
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
          <select
            aria-label="Sort projects"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            {['Newest', 'Oldest', 'Deadline', 'Priority'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      )}
      {!!chips.length && (
        <div className="row wrap chips">
          {chips.map((k) => (
            <button key={k} onClick={() => change({ [k]: '' })}>
              {k === 'health' && q[k] === 'Rework' ? 'Rejection history' : q[k]}{' '}
              <X size={14} />
            </button>
          ))}
          <button onClick={clear}>Clear all</button>
          {!activity && (
            <a href={'/activity' + location.search}>
              Open Activity <ArrowUpRight size={14} />
            </a>
          )}
        </div>
      )}
      {!rows.length ? (
        <Empty>No projects match this view</Empty>
      ) : list ? (
        <div className="list">{rows.map(render)}</div>
      ) : (
        <div className="columns">
          {stages.map((s, i) => {
            const items = rows.filter((p) => stage(p) === s)
            return (
              <section key={s}>
                <h3>
                  <i className={'dot d' + i} />
                  {s}
                  <small>{items.length}</small>
                </h3>
                {items.length ? items.map(render) : <small>No projects</small>}
              </section>
            )
          })}
        </div>
      )}
    </section>
  )
}
