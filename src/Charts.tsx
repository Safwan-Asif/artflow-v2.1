import { useMemo, useState } from 'react'
import { sankey } from 'd3-sankey'
import { area, line, curveMonotoneX } from 'd3-shape'
import { motion } from 'motion/react'
import {
  ArrowDownRight,
  ArrowUpRight,
  ChartNoAxesGantt,
  GitFork,
  Timer,
} from 'lucide-react'
import { categories, departments, type Action, type Project } from './domain'
import {
  ages,
  dateInput,
  flows,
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
type Props = {
  all: Action[]
  now: number
  filter: Filter
  activeCategory?: string
  activeDepartment?: string
  activeHealth?: string
}
function Details({
  title,
  rows,
  now,
}: {
  title: string
  rows: Action[]
  now: number
}) {
  const s = summary(rows, now)
  return (
    <Hint title={title}>
      <span>
        {s.projects} projects · {s.count} actions
      </span>
      <span>
        {s.within} within deadline · {s.overdue} overdue
      </span>
      <span>
        Average {s.average} · Oldest {s.oldest}
      </span>
    </Hint>
  )
}
type Link = { rows: Action[] }
type Node = { id: string }
export function LivingSankey({
  all,
  now,
  filter,
  activeCategory,
  activeDepartment,
  activeHealth,
}: Props) {
  const [mode, set] = useState<Mode>('Workload')
  const [hover, highlight] = useState('')
  const graph = useMemo(() => {
    const links = flows(all, mode, now)
    if (!links.length) return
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
    // Keep the flow proportional at every cross-section. The busiest port
    // on each side sets a shared taper for all ribbons at that edge.
    const columns = [0, 1].map((depth) =>
      layout.nodes.filter((n) => n.depth === depth),
    )
    const maxValue = Math.max(...links.map((link) => link.value))
    const unit = Math.min(
      48 / maxValue,
      235 / links.reduce((sum, l) => sum + l.value, 0),
    )
    const scales = columns.map((column) =>
      Math.min(
        1,
        Math.min(44, 224 / column.length) /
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
    const peak = maxValue * unit
    const lead = layout.nodes
      .filter((n) => n.depth)
      .sort((a, b) => b.value! - a.value!)[0]?.id
    const renderedLinks = layout.links.map((l) => {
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
        peak,
        startScale: scales[0],
        endScale: scales[1],
      }
      return {
        link: l,
        id,
        sourceId: a.id,
        targetId: b.id,
        silk,
        pathD: ribbonPath(silk),
        hitStroke: Math.max(0, 10 - silk.width),
      }
    })
    const visible = layout.links.flatMap((l) => l.rows)
    const nodeRows = new Map<string, Action[]>()
    for (const n of layout.nodes) {
      const left = !n.depth
      nodeRows.set(
        n.id,
        visible.filter((a) =>
          left ? a.project.category === n.id : a.gate.owner === n.id,
        ),
      )
    }
    return {
      ...layout,
      scales,
      peak,
      lead,
      renderedLinks,
      nodeRows,
      summary: summary(visible, now),
    }
  }, [all, now, mode])
  const lead = graph?.lead
  const s = graph?.summary ?? summary([], now)
  const hours = mode === 'Waiting hours'
  const unit = (v: number) =>
    hours
      ? Intl.NumberFormat('en', {
          notation: 'compact',
          maximumFractionDigits: 1,
        }).format(v) + 'h'
      : v
  const health = mode === 'Workload' ? '' : mode
  const on = (id: string) => ({
    onMouseEnter: () => highlight(id),
    onMouseLeave: () => highlight(''),
    onFocus: () => highlight(id),
    onBlur: () => highlight(''),
  })
  const active = hover
    ? graph?.renderedLinks.find((l) => hover === l.id)
    : undefined
  return (
    <section className="panel flow">
      <div className="between row wrap">
        <div className="row wrap">
          <h2>
            <GitFork className="branch" />
            Living Sankey
          </h2>
          <small>
            {hours
              ? s.total.toFixed(1) + ' cumulative action-hours'
              : s.count +
                (health ? ' overdue' : ' outstanding') +
                ' actions'}{' '}
            · {s.projects} {s.projects === 1 ? 'project' : 'projects'}
          </small>
        </div>
        <Tabs options={modes} value={mode} set={set} id="flow" />
      </div>
      {!graph ? (
        <Empty>
          {all.length ? 'No actions in this measure' : 'No outstanding actions'}
        </Empty>
      ) : (
        <div
          className="diagram"
          style={
            {
              '--owners': graph.nodes.filter((n) => n.depth).length,
            } as React.CSSProperties
          }
        >
          <svg
            viewBox="0 0 1000 256"
            preserveAspectRatio="none"
            aria-label="Outstanding actions by category and owner"
          >
            {graph.renderedLinks.map((item) => {
              const { link: l, id, sourceId, targetId, silk, pathD, hitStroke } =
                item
              const match = hover
                ? [id, sourceId, targetId].includes(hover)
                : (!activeCategory || sourceId === activeCategory) &&
                  (!activeDepartment || targetId === activeDepartment)
              const select = () =>
                filter({ category: sourceId, department: targetId, health })
              const label = sourceId + ' to ' + targetId + ' · ' + unit(l.value)
              return (
                <g
                  key={sourceId + targetId}
                  data-dim={match ? undefined : 'true'}
                  {...on(id)}
                >
                  <SilkRibbon {...silk} />
                  <path
                    className="ribbon-hit"
                    d={pathD}
                    stroke="transparent"
                    fill="transparent"
                    strokeWidth={hitStroke}
                    role="button"
                    aria-label={label}
                    tabIndex={0}
                    onClick={select}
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
            const rows = graph.nodeRows.get(n.id) ?? []
            const isFilterActive = left
              ? activeCategory === n.id
              : activeDepartment === n.id
            const dimNode =
              !hover &&
              (left
                ? !!activeCategory && activeCategory !== n.id
                : !!activeDepartment && activeDepartment !== n.id)
            return (
              <button
                key={n.id}
                className={
                  'node ' +
                  (hours ? 'hours ' : '') +
                  (left ? 'source' : 'target') +
                  (n.id === lead ? ' lead' : '') +
                  (isFilterActive ? ' active-filter' : '')
                }
                data-dim={dimNode ? 'true' : undefined}
                style={{ top: (n.y0! + n.y1!) / 5.12 + '%' }}
                {...on(n.id)}
                onClick={() =>
                  filter(
                    left
                      ? isFilterActive && (!health || activeHealth === health)
                        ? { category: '', health: '' }
                        : { category: n.id, health }
                      : isFilterActive && (!health || activeHealth === health)
                        ? { department: '', health: '' }
                        : { department: n.id, health },
                  )
                }
              >
                <Badge name={n.id} />
                <span>{n.id}</span>
                <b>{unit(n.value!)}</b>
                {hover === n.id && (
                  <Details title={n.id} rows={rows} now={now} />
                )}
              </button>
            )
          })}
          {active && (
            <Details
              title={active.sourceId + ' → ' + active.targetId}
              rows={active.link.rows}
              now={now}
            />
          )}
        </div>
      )}
    </section>
  )
}
export function Workload({
  all,
  filter,
  now,
  activeDepartment,
  activeHealth,
}: Props) {
  const groups = useMemo(
    () =>
      departments
        .map((owner) => {
          const rows = all.filter((a) => a.gate.owner === owner)
          return { owner, rows, summary: summary(rows, now) }
        })
        .filter((g) => g.rows.length)
        .sort((a, b) => b.rows.length - a.rows.length),
    [all, now],
  )
  return (
    <section
      className={
        'panel workload' +
        (activeHealth === 'Overdue' ? ' overdue-filter' : '')
      }
    >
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
            {groups.map(({ owner, rows, summary: s }) => {
              const isActive = activeDepartment === owner
              const isDim = !!activeDepartment && !isActive
              return (
                <div
                  className={'bar' + (isActive ? ' active-filter' : '')}
                  data-dim={isDim ? 'true' : undefined}
                  key={owner}
                >
                  <button
                    onClick={() =>
                      filter(
                        isActive && !activeHealth
                          ? { department: '' }
                          : { department: owner },
                      )
                    }
                  >
                    {owner}
                  </button>
                  <div className="track">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      style={{
                        width: (s.count / groups[0].rows.length) * 100 + '%',
                        transformOrigin: 'left center',
                      }}
                    >
                      {s.within > 0 && (
                        <button
                          aria-label={owner + ' workload'}
                          style={{ background: hues[owner], flex: s.within }}
                          onClick={() =>
                            filter(
                              isActive && !activeHealth
                                ? { department: '' }
                                : { department: owner },
                            )
                          }
                        />
                      )}
                      {s.overdue > 0 && (
                        <button
                          className="red"
                          style={{ flex: s.overdue }}
                          aria-label={owner + ' overdue'}
                          onClick={() =>
                            filter(
                              isActive && activeHealth === 'Overdue'
                                ? { department: '', health: '' }
                                : { department: owner, health: 'Overdue' },
                            )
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
            Within deadline <i className="red" />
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
  const computed = useMemo(() => {
    const bins = age ? ages(active, now) : periods(projects, now, q)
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
    return {
      bins,
      rows,
      previous,
      info,
      delta,
      data,
      max,
      x,
      y,
      lineD: path(values) || '',
      underD: under(values) || '',
      prevD: path(data.map((b) => b.old)) || '',
    }
  }, [age, active, projects, now, q])
  const { bins, rows, previous, info, delta, data, max, x, y, lineD, underD, prevD } =
    computed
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
            <svg viewBox="0 0 600 110" preserveAspectRatio="none" aria-hidden>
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
                  <path d={underD} fill="url(#shade)" />
                  <path
                    d={prevD}
                    className="comparison"
                    strokeDasharray="4 5"
                    fill="none"
                  />
                  <path
                    d={lineD}
                    stroke="var(--accent-primary)"
                    strokeOpacity={0.22}
                    fill="none"
                    strokeWidth={6}
                  />
                  <motion.path
                    d={lineD}
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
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
