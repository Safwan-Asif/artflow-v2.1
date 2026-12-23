import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { sankey } from 'd3-sankey'
import { area, line, curveMonotoneX } from 'd3-shape'
import { motion } from 'motion/react'
import {
  ArrowDownRight,
  ArrowUpRight,
  ChartNoAxesGantt,
  Maximize2,
  Minimize2,
  RotateCcw,
  Timer,
} from 'lucide-react'
import { categories, departments, type Action, type Project } from './domain'
import {
  ages,
  dateInput,
  flows,
  formatHours,
  rejections,
  urgency,
  modes,
  periods,
  stats,
  summary,
  type Mode,
  type Query,
  type Filter,
} from './metrics'
import { Badge, Empty, Hint, hues, Tabs } from './ui'
import { SilkRibbon, ribbonPath } from './SilkRibbon'
type Props = { all: Action[]; now: number; filter: Filter }
function Details({
  title,
  rows,
  now,
}: {
  title: string
  rows: Action[]
  now: number
}) {
  if (rows[0]?.gate.status === 'Rejected')
    return (
      <Hint title={title}>
        <span>
          {rows.length} rejection events ·{' '}
          {new Set(rows.map((a) => a.project.id)).size} projects
        </span>
        <span>All versions of active projects</span>
      </Hint>
    )
  const s = summary(rows, now)
  return (
    <Hint title={title}>
      <span>
        {s.projects} projects · {s.count} actions
      </span>
      <span>
        {s.within} within deadline (
        {rows.filter((a) => urgency(a, now) === 'Due soon').length} due ≤24h) ·{' '}
        {s.overdue} overdue
      </span>
      <span>
        Average {s.average} · Oldest {s.oldest}
      </span>
    </Hint>
  )
}
function FlowReadout({
  title,
  rows,
  now,
  accent,
}: {
  title?: string
  rows?: Action[]
  now: number
  accent?: string
}) {
  if (!title || !rows) {
    return (
      <div className="flow-readout is-idle" aria-live="polite">
        <span>Hover a stream or node to inspect · Click to filter board</span>
      </div>
    )
  }
  if (rows[0]?.gate.status === 'Rejected') {
    const projectCount = new Set(rows.map((a) => a.project.id)).size
    return (
      <div
        className="flow-readout"
        aria-live="polite"
        style={{ '--readout-hue': accent || 'var(--champagne)' } as CSSProperties}
      >
        <strong>
          <i />
          {title}
        </strong>
        <span>
          {rows.length} rejection events · {projectCount}{' '}
          {projectCount === 1 ? 'project' : 'projects'}
        </span>
        <span className="flow-readout-muted">All versions of active projects</span>
      </div>
    )
  }
  const s = summary(rows, now)
  const dueSoon = rows.filter((a) => urgency(a, now) === 'Due soon').length
  return (
    <div
      className="flow-readout"
      aria-live="polite"
      style={{ '--readout-hue': accent || 'var(--accent)' } as CSSProperties}
    >
      <strong>
        <i />
        {title}
      </strong>
      <span>
        {s.projects} {s.projects === 1 ? 'project' : 'projects'} · {s.count}{' '}
        {s.count === 1 ? 'action' : 'actions'}
      </span>
      <span className="flow-readout-sep">·</span>
      <span className="good">{s.within} on track</span>
      {dueSoon > 0 && (
        <>
          <span className="flow-readout-sep">·</span>
          <span className="Pending">{dueSoon} due ≤24h</span>
        </>
      )}
      {s.overdue > 0 && (
        <>
          <span className="flow-readout-sep">·</span>
          <span className="bad">{s.overdue} overdue</span>
        </>
      )}
      <span className="flow-readout-muted">
        Avg {s.average} · Oldest {s.oldest}
      </span>
    </div>
  )
}
type Link = { rows: Action[] }
type Node = { id: string }
const flowColumns: Record<Mode, [string, string]> = {
  Workload: ['Projects', 'Dept. tasks'],
  Overdue: ['Late projects', 'Overdue tasks'],
  'Waiting Time': ['Waiting projects', 'Waiting time'],
  Rework: ['Rework projects', 'Rejections'],
}

export function LivingSankey({
  all,
  now,
  filter,
  activeProjects,
  department,
  category,
  activeHealth,
  reset,
}: Props & {
  category?: string
  activeHealth?: string
  department?: string
  activeProjects: Project[]
  reset: () => void
}) {
  const [mode, set] = useState<Mode>('Workload')
  const [hover, highlight] = useState('')
  const leaveTimer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(leaveTimer.current), [])

  const enter = (id: string) => {
    window.clearTimeout(leaveTimer.current)
    highlight(id)
  }
  const leave = () => {
    window.clearTimeout(leaveTimer.current)
    leaveTimer.current = window.setTimeout(() => highlight(''), 55)
  }

  const graph = useMemo(() => {
    const links = flows(
      mode === 'Rework' ? rejections(activeProjects) : all,
      mode,
      now,
    )
    if (!links.length) return
    // Deduplicate across all outgoing ribbons without changing layout weights.
    const projects = new Map<string, Set<string>>()
    for (const link of links) {
      const ids = projects.get(link.source) ?? new Set<string>()
      for (const { project } of link.rows) ids.add(project.id)
      projects.set(link.source, ids)
    }
    const nodes = [...categories, ...departments]
      .filter((id) => links.some((l) => l.source === id || l.target === id))
      .map((id) => ({ id }))
    const layout = sankey<Node, Link>()
      .nodeId((n) => n.id)
      .nodeWidth(7)
      .nodePadding(16)
      .nodeSort(null)
      .extent([
        [0, 8],
        [1000, 248],
      ])({ nodes, links })
    // Keep every port bundle strictly inside the flat straight vertical edge of
    // each rounded box so ribbons never spill past corner radii.
    const columns = [0, 1].map((depth) =>
      layout.nodes.filter((n) => n.depth === depth),
    )
    const maxValue = Math.max(...links.map((link) => link.value))
    const unit = Math.min(
      34 / maxValue,
      190 / links.reduce((sum, l) => sum + l.value, 0),
    )
    const scales = columns.map((column) =>
      Math.min(
        1,
        Math.min(20, 148 / column.length) /
          (unit * Math.max(...column.map((n) => n.value!))),
      ),
    )
    for (const l of layout.links) l.width = l.value * unit
    columns.forEach((column, side) => {
      const step = 256 / column.length
      column.forEach((node, index) => {
        const centre = step * (index + 0.5)
        const half = (node.value! * unit * scales[side]) / 2
        node.y0 = centre - half
        node.y1 = centre + half
        let y = node.y0
        for (const link of side ? node.targetLinks! : node.sourceLinks!) {
          const thickness = link.width! * scales[side]
          if (side) link.y1 = y + thickness / 2
          else link.y0 = y + thickness / 2
          y += thickness
        }
      })
    })
    layout.links.sort((a, b) => a.value - b.value)
    return { ...layout, projects, scales, peak: maxValue * unit }
  }, [all, now, mode, activeProjects])
  const visible = graph?.links.flatMap((l) => l.rows) ?? []
  const hours = mode === 'Waiting Time'
  const unit = (v: number) =>
    hours ? formatHours(v) : v
  const health = mode === 'Workload' ? '' : mode
  const on = (id: string) => ({
    onMouseEnter: () => enter(id),
    onMouseLeave: leave,
    onFocus: () => enter(id),
    onBlur: () => highlight(''),
  })
  const active = graph?.links.find((l) => hover === 'r' + l.index)
  const hoveredNode = graph?.nodes.find((n) => n.id === hover)
  const connectedNodes = useMemo(() => {
    const setIds = new Set<string>()
    if (!graph || !hover) return setIds
    if (active) {
      setIds.add((active.source as Node).id)
      setIds.add((active.target as Node).id)
      return setIds
    }
    setIds.add(hover)
    for (const l of graph.links) {
      const sId = (l.source as Node).id
      const tId = (l.target as Node).id
      if (sId === hover) setIds.add(tId)
      if (tId === hover) setIds.add(sId)
    }
    return setIds
  }, [graph, hover, active])
  const selected = department || (active ? (active.target as Node).id : hover)
  const lead = graph?.nodes.find((n) => n.depth && n.id === selected)?.id

  const readout = active
    ? {
        title: (active.source as Node).id + ' → ' + (active.target as Node).id,
        rows: active.rows,
        accent: hues[(active.source as Node).id],
      }
    : hoveredNode
      ? {
          title: hoveredNode.id,
          rows: visible.filter((a) =>
            !hoveredNode.depth
              ? a.project.category === hoveredNode.id
              : a.gate.owner === hoveredNode.id,
          ),
          accent: hues[hoveredNode.id],
        }
      : undefined

  return (
    <section
      className="panel flow"
      data-mode={mode}
      aria-label="Workflow by category and department"
    >
      <div className="flow-header">
        <div className="row flowControls">
          <Tabs
            options={modes}
            value={mode}
            set={(m) => {
              highlight('')
              set(m)
            }}
            id="flow"
          />
          <button
            title="Reset flow and filters"
            onClick={() => {
              reset()
              set('Workload')
              highlight('')
            }}
          >
            <RotateCcw size={15} />
          </button>
          {document.fullscreenEnabled && (
            <button
              title="Toggle full screen"
              onClick={(e) =>
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : e.currentTarget.closest('section')?.requestFullscreen()
              }
            >
              <Maximize2 size={15} />
              <Minimize2 size={15} />
            </button>
          )}
        </div>
        <FlowReadout
          title={readout?.title}
          rows={readout?.rows}
          now={now}
          accent={readout?.accent}
        />
      </div>
      {!graph ? (
        <Empty>
          {mode === 'Rework'
            ? 'No recorded rejections on active projects'
            : all.length
              ? 'No actions in this measure'
              : 'No outstanding actions'}
        </Empty>
      ) : (
        <div
          className="diagram"
          data-hovering={hover ? 'true' : 'false'}
          style={
            {
              '--owners': graph.nodes.filter((n) => n.depth).length,
            } as CSSProperties
          }
        >
          <div className="flow-columns">
            <span>{flowColumns[mode][0]}</span>
            <span>{flowColumns[mode][1]}</span>
          </div>
          <svg
            style={{
              animationName:
                mode === 'Overdue' || mode === 'Rework'
                  ? 'flow-change'
                  : 'flow-in',
            }}
            viewBox="0 0 1000 256"
            preserveAspectRatio="none"
            aria-label={mode + ' by category and department'}
          >
            {graph.links.map((l) => {
              const a = l.source as Node,
                b = l.target as Node,
                id = 'r' + l.index
              const silk = {
                id,
                source: a.id,
                target: b.id,
                gold: b.id === lead,
                start: l.y0!,
                end: l.y1!,
                width: l.width!,
                peak: graph.peak,
                startScale: graph.scales[0],
                endScale: graph.scales[1],
              }
              const match = hover
                ? [id, a.id, b.id].includes(hover)
                : !lead || lead === b.id
              const select = () => {
                highlight('')
                filter({ category: a.id, department: b.id, health })
              }
              const label = a.id + ' to ' + b.id + ' · ' + unit(l.value)
              return (
                <g
                  key={a.id + b.id}
                  className={
                    'ribbon-group ' +
                    (hover
                      ? match
                        ? 'is-active'
                        : 'is-dim'
                      : lead === b.id
                        ? 'is-active'
                        : 'is-rest')
                  }
                  {...on(id)}
                  style={{
                    opacity: match ? 1 : hover ? 0.14 : 0.56,
                  }}
                >
                  <SilkRibbon {...silk} />
                  <path
                    className="ribbon-hit"
                    d={ribbonPath(silk)}
                    stroke="transparent"
                    fill="transparent"
                    strokeWidth={Math.max(0, 18 - silk.width)}
                    role="button"
                    aria-label={label}
                    tabIndex={0}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.currentTarget.blur()
                      select()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        select()
                      }
                    }}
                  />
                </g>
              )
            })}
          </svg>
          {graph.nodes.map((n) => {
            const left = !n.depth
            const isConnected = connectedNodes.has(n.id)
            const isHovered = hover === n.id
            const isDim = !!hover && !isConnected
            return (
              <button
                key={n.id}
                aria-pressed={left ? category === n.id : department === n.id}
                className={
                  'node ' +
                  (hours && !left ? 'hours ' : '') +
                  (left ? 'source' : 'target') +
                  (n.id === lead ? ' lead' : '') +
                  (isConnected ? ' connected' : '') +
                  (isHovered ? ' is-hovered' : '') +
                  (isDim ? ' is-dim' : '')
                }
                style={
                  {
                    top: (n.y0! + n.y1!) / 5.12 + '%',
                    '--node-hue': hues[n.id] || 'var(--accent)',
                  } as CSSProperties
                }
                {...on(n.id)}
                onClick={() =>
                  filter(
                    (left ? category : department) === n.id &&
                      (activeHealth || '') === health
                      ? { [left ? 'category' : 'department']: '', health: '' }
                      : { [left ? 'category' : 'department']: n.id, health },
                  )
                }
              >
                <Badge name={n.id} />
                <span>{n.id}</span>
                <b>{left ? graph.projects.get(n.id)?.size : unit(n.value!)}</b>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
export function Workload({
  all,
  filter,
  now,
  department,
}: Props & { department?: string }) {
  const groups = departments
    .map((owner) => ({
      owner,
      rows: all.filter((a) => a.gate.owner === owner),
    }))
    .filter((g) => g.rows.length)
    .sort((a, b) => b.rows.length - a.rows.length)
  return (
    <section className="panel workload">
      <div className="row between wrap">
        <h2>
          <ChartNoAxesGantt />
          Department workload
        </h2>
        <small>{all.length} actions</small>
      </div>
      {!groups.length ? (
        <Empty>No pending reviews or actions</Empty>
      ) : (
        <>
          <div className="bars">
            {groups.map(({ owner, rows }) => {
              const s = summary(rows, now)
              const soon = rows.filter(
                (a) => urgency(a, now) === 'Due soon',
              ).length
              const safe = s.within - soon
              return (
                <div
                  className="bar"
                  data-picked={department === owner}
                  key={owner}
                >
                  <button onClick={() => filter({ department: owner })}>
                    <Badge name={owner} />
                    {owner}
                  </button>
                  <div className="track">
                    <motion.div
                      initial={false}
                      transition={{ duration: 0.18 }}
                      animate={{
                        width: (s.count / groups[0].rows.length) * 100 + '%',
                      }}
                    >
                      {safe > 0 && (
                        <button
                          aria-label={owner + ' within deadline'}
                          style={{
                            background: 'var(--arctic-blue)',
                            flex: safe,
                          }}
                          onClick={() =>
                            filter({
                              department: owner,
                              health: 'Within deadline',
                            })
                          }
                        />
                      )}
                      {soon > 0 && (
                        <button
                          className="soon"
                          style={{ flex: soon }}
                          aria-label={owner + ' due within 24 hours'}
                          onClick={() =>
                            filter({ department: owner, health: 'Due soon' })
                          }
                        />
                      )}
                      {s.overdue > 0 && (
                        <button
                          className="red"
                          style={{ flex: s.overdue }}
                          aria-label={owner + ' overdue'}
                          onClick={() =>
                            filter({ department: owner, health: 'Overdue' })
                          }
                        />
                      )}
                    </motion.div>
                  </div>
                  <b>{s.count}</b>
                  <Details title={owner} rows={rows} now={now} />
                </div>
              )
            })}
          </div>
          <small className="legend">
            <i />
            Within deadline <i className="soon" /> Due ≤24h{' '}
            <i className="red" />
            Overdue
          </small>
        </>
      )}
    </section>
  )
}
type TrendProps = {
  projects: Project[]
  active: Project[]
  q: Query
  change: Filter
  now: number
  show: (title: string, rows: Project[], previous?: Project[]) => void
}
export function Trend({ projects, active, q, change, now, show }: TrendProps) {
  const [mode, set] = useState('Turnaround')
  const [focus, select] = useState<number>()
  const age = mode === 'Ageing'
  const period = q.period || '30D'
  const { from, to } = q
  const bins = useMemo(
    () =>
      age ? ages(active, now) : periods(projects, now, { period, from, to }),
    [age, active, now, projects, period, from, to],
  )
  const rows = bins.flatMap((b) => b.rows),
    previous = bins.flatMap((b) => b.previous)
  const info = stats(rows, now, age),
    prev = stats(previous, now).avg
  const delta =
    prev && info.avg !== null ? ((info.avg - prev) / prev) * 100 : null
  const data = bins.map((b) => ({
    ...b,
    value: age ? b.rows.length : stats(b.rows, now).avg,
    old: stats(b.previous, now).avg,
    median: stats(b.rows, now).median,
  }))
  const max = Math.max(
    1,
    Math.ceil(Math.max(...data.flatMap((b) => [b.value || 0, b.old || 0]))),
  )
  const x = (i: number) =>
    age
      ? ((i + 0.5) * 600) / data.length
      : data.length === 1
        ? 300
        : (i * 600) / (data.length - 1)
  const y = (n: number) => 103 - (n / max) * 98
  const path = line<number | null>()
    .defined((v) => v !== null)
    .x((_, i) => x(i))
    .y((v) => y(v!))
    .curve(curveMonotoneX)
  const under = area<number | null>()
    .defined((v) => v !== null)
    .x((_, i) => x(i))
    .y0(103)
    .y1((v) => y(v!))
    .curve(curveMonotoneX)
  const values = data.map((b) => b.value)
  const best = age
    ? null
    : Math.min(...values.filter((v): v is number => v !== null))
  const today = dateInput(now).slice(0, 10)
  return (
    <section className="panel trend">
      <div className="between row wrap">
        <h2>
          <Timer />
          Project {mode.toLowerCase()}
        </h2>
        <div className="row">
          <button
            className="swap"
            onClick={() => set(age ? 'Turnaround' : 'Ageing')}
          >
            {age ? 'Turnaround' : 'Ageing'}
          </button>
          {!age && (
            <select
              aria-label="Reporting window"
              value={period}
              onChange={(e) =>
                change({
                  period: e.target.value,
                  from: dateInput(now - 29 * 86400000).slice(0, 10),
                  to: today,
                })
              }
            >
              {['7D', '30D', '90D', 'YTD', 'Custom'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      {!age && period === 'Custom' && (
        <div className="row wrap">
          {['from', 'to'].map((k) => (
            <input
              type="date"
              key={k}
              aria-label={k}
              max={today}
              value={q[k] || ''}
              onChange={(e) => change({ [k]: e.target.value })}
            />
          ))}
        </div>
      )}
      {info.avg === null ? (
        <Empty>
          {age
            ? 'No open projects with registration dates'
            : !bins.length
              ? 'Select a valid date range'
              : 'No eligible closures with request dates in this period'}
        </Empty>
      ) : (
        <>
          <div className="row wrap numbers">
            <button onClick={() => show(mode, rows)}>
              <strong>{info.avg.toFixed(1)} days</strong>
            </button>
            {delta !== null && (
              <span className={delta > 0 ? 'bad' : 'good'}>
                {delta > 0 ? <ArrowUpRight /> : <ArrowDownRight />}
                {Math.abs(delta).toFixed(1)}%
              </span>
            )}
            <small>
              {!age && delta !== null ? 'vs previous period · ' : ''}
              {rows.length}{' '}
              {age ? 'open · average since registration' : 'completed'}
            </small>
            {age && (
              <button
                onClick={() =>
                  show(
                    'Oldest project',
                    [...rows]
                      .sort((a, b) => a.registered - b.registered)
                      .slice(0, 1),
                  )
                }
              >
                Oldest {info.oldest?.toFixed(1)}d
              </button>
            )}
          </div>
          <div className="plot" onMouseLeave={() => select(undefined)}>
            <svg
              viewBox="0 0 600 110"
              preserveAspectRatio="none"
              aria-hidden
              key={period + mode + q.category + (q.from || '') + (q.to || '')}
            >
              {focus !== undefined && data[focus] && (
                <line
                  x1={x(focus)}
                  x2={x(focus)}
                  y1="0"
                  y2="103"
                  stroke="var(--muted)"
                  strokeDasharray="3 4"
                />
              )}
              <defs>
                <linearGradient id="shade" x2="0" y2="1">
                  <stop stopColor="var(--accent-primary)" stopOpacity=".98" />
                  <stop
                    offset=".54"
                    stopColor="var(--accent-primary)"
                    stopOpacity=".34"
                  />
                  <stop
                    offset="1"
                    stopColor="var(--approved)"
                    stopOpacity="0"
                  />
                </linearGradient>
              </defs>
              {[0, 0.5, 1].map((n) => (
                <path
                  key={n}
                  d={'M0 ' + y(max * n) + 'h600'}
                  stroke="var(--border)"
                  strokeDasharray="4 4"
                />
              ))}
              {age ? (
                data.map((b, i) => (
                  <rect
                    key={i}
                    x={x(i) - 18}
                    y={y(b.value!)}
                    width={36}
                    height={103 - y(b.value!)}
                    rx={4}
                    fill="var(--approved)"
                  />
                ))
              ) : (
                <>
                  <motion.path
                    initial={false}
                    animate={{ d: under(values) || '' }}
                    transition={{ duration: 0.25 }}
                    fill="url(#shade)"
                  />
                  <path
                    d={path(data.map((b) => b.old)) || ''}
                    className="comparison"
                    strokeDasharray="4 5"
                    fill="none"
                  />
                  <motion.path
                    d={path(values) || ''}
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.28 }}
                    stroke="var(--accent-primary)"
                    fill="none"
                    strokeWidth={2.5}
                  />
                  {data.map((b, i) => (
                    <g key={i}>
                      {b.old !== null && (
                        <circle
                          cx={x(i)}
                          cy={y(b.old)}
                          r={
                            data.length === 1 ||
                            (!data[i - 1]?.old && !data[i + 1]?.old)
                              ? 2.3
                              : 0
                          }
                          fill="var(--lavender)"
                        />
                      )}
                      {b.value !== null && (
                        <circle
                          cx={x(i)}
                          cy={y(b.value)}
                          r={
                            focus === i
                              ? 5
                              : b.value === best
                                ? 3.5
                                : !data[i - 1]?.value && !data[i + 1]?.value
                                  ? 3
                                  : 0
                          }
                          fill="var(--accent-primary)"
                        />
                      )}
                    </g>
                  ))}
                </>
              )}
            </svg>
            {[0, 0.5, 1].map((n) => (
              <small
                className="axis"
                key={n}
                style={{ top: y(n * max) / 1.1 + '%' }}
              >
                {n * max}
                {!age && 'd'}
              </small>
            ))}
            {data.map((b, i) => (
              <button
                className="tick"
                aria-label={b.label + ' · ' + b.rows.length + ' projects'}
                key={i}
                style={{ left: x(i) / 6 + '%', width: 100 / data.length + '%' }}
                onFocus={() => select(i)}
                onBlur={() => select(undefined)}
                onMouseEnter={() => select(i)}
                onClick={() => show(b.label, b.rows, b.previous)}
              >
                {(i === 0 ||
                  i === data.length - 1 ||
                  (i % Math.ceil(data.length / 5) === 0 &&
                    i < data.length - 1)) && (
                  <small>{age ? b.label : b.label.split(' – ')[0]}</small>
                )}
                {i === focus && (
                  <Hint title={b.label}>
                    <span>{b.rows.length} projects</span>
                    {best !== null && b.value === best && (
                      <span>Fastest mean turnaround</span>
                    )}
                    {!age && (
                      <>
                        <span>
                          Mean {b.value?.toFixed(1) ?? '—'}d · Median{' '}
                          {b.median?.toFixed(1) ?? '—'}d
                        </span>
                        <span>
                          Previous {b.old?.toFixed(1) ?? '—'}d ·{' '}
                          {b.previous.length} projects
                        </span>
                      </>
                    )}
                  </Hint>
                )}
              </button>
            ))}
          </div>
          <small className="legend">
            <i />
            {age ? 'Open projects by age' : 'Mean turnaround (days)'}
            {!age && previous.length > 0 && (
              <>
                <i className="dash" />
                Previous period
              </>
            )}
          </small>
        </>
      )}
    </section>
  )
}
