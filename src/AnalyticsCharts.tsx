import { useId, useState, type ReactNode } from 'react'
import { arc, pie, area, line, curveMonotoneX } from 'd3-shape'
import {
  ChartNoAxesColumn,
  ChartPie,
  ChartSpline,
  LayoutDashboard,
  Network,
} from 'lucide-react'
import { SilkRibbon, ribbonEnds } from './SilkRibbon'
import { icons } from './ui'
import { day } from './domain'
import {
  count,
  mean,
  sum,
  groups,
  departmentsOf,
  type Row,
  type Field,
} from './analytics.ts'
import { date } from './metrics'

export const colors = [
  '#39dfc6',
  '#65bbff',
  '#a596ff',
  '#df97fa',
  '#ffbd79',
  '#8edab0',
  '#f995be',
  '#ccd987',
]
export const signals = ['#60efb5', '#ffca68', '#ff8184']
export type Datum = { name: string; n: number; rows: Row[]; color?: string }
export type Pick = (name: string, rows: Row[]) => void
export function Panel({
  title,
  tools,
  children,
  span = 3,
  icon = <ChartNoAxesColumn />,
}: {
  title: string
  tools?: ReactNode
  children: ReactNode
  span?: number
  icon?: ReactNode
}) {
  return (
    <div className={'an-panel an-s' + span}>
      <div className="an-heading">
        <h3>
          {icon}
          {title}
        </h3>
        {tools}
      </div>
      {children}
    </div>
  )
}
export function Blank() {
  return <div className="an-blank">No matching records</div>
}
export function dataFor(
  rows: Row[],
  key: Field,
  measure: (rs: Row[]) => number = (rs) => rs.length,
) {
  return groups(rows, key)
    .map(([name, list]) => ({ name, n: measure(list), rows: list }))
    .filter((d) => d.n > 0)
    .sort((a, b) => b.n - a.n)
}
type ChartProps = {
  title: string
  data: Datum[]
  pick: Pick
  chosen?: string
  span?: number
}
export function Bars({ title, data, pick, chosen, span }: ChartProps) {
  const max = Math.max(1, ...data.map((d) => d.n))
  return (
    <Panel title={title} span={span}>
      <div className="an-bars">
        {data.length ? (
          data.map(({ name, n, rows, color }, i) => (
            <button
              key={name}
              aria-pressed={name === chosen}
              title={name + ' · ' + n}
              onClick={() => pick(name, rows)}
            >
              <span>{name}</span>
              <i>
                <b
                  style={{
                    width: (n / max) * 100 + '%',
                    color: color || colors[i % 8],
                    backgroundColor: color || colors[i % 8],
                  }}
                />
              </i>
              <strong>{n}</strong>
            </button>
          ))
        ) : (
          <Blank />
        )}
      </div>
    </Panel>
  )
}
export function Wheel({
  title,
  data,
  pick,
  chosen,
  span,
  solid = false,
  center,
  unit,
}: { solid?: boolean; center?: string; unit?: string } & ChartProps) {
  const uid = useId()
  const slices = pie<Datum>()
    .sort(null)
    .value((d) => d.n)(data)
  const path = arc<(typeof slices)[number]>()
    .cornerRadius(solid ? 0.6 : 1.4)
    .innerRadius(solid ? 0 : 35)
    .outerRadius(49)
  const total = data.reduce((s, d) => s + d.n, 0)
  return (
    <Panel title={title} span={span} icon={<ChartPie />}>
      {!total ? (
        <Blank />
      ) : (
        <div className="an-wheel">
          <svg viewBox="-51 -51 102 102" aria-hidden="true">
            <defs>
              {slices.map((s, i) => {
                const tint = s.data.color || colors[i % 8]
                return (
                  <radialGradient
                    key={i}
                    id={uid + i}
                    gradientUnits="userSpaceOnUse"
                    cx="0"
                    cy="0"
                    r="49"
                  >
                    <stop stopColor={tint} stopOpacity={solid ? 0.62 : 0.9} />
                    <stop offset=".72" stopColor={tint} />
                    <stop offset=".84" stopColor={tint} stopOpacity=".81" />
                    <stop offset=".975" stopColor={tint} />
                    <stop offset="1" stopColor="#f1ffef" />
                  </radialGradient>
                )
              })}
            </defs>
            {!solid && (
              <circle
                r="31.5"
                stroke="var(--border)"
                strokeWidth=".6"
                fill="none"
              />
            )}
            {slices.map((s, i) => (
              <path
                key={s.data.name}
                d={path(s)!}
                fill={'url(#' + uid + i + ')'}
                style={{
                  color: s.data.color || colors[i % 8],
                  strokeWidth: 0.4,
                }}
                stroke="currentColor"
                onClick={() => pick(s.data.name, s.data.rows)}
              >
                <title>
                  {s.data.name} · {s.value} (
                  {Math.round((s.value * 100) / total)}%)
                </title>
              </path>
            ))}
            {!solid && (
              <text textAnchor="middle" y={unit ? 1 : 6}>
                {center ?? total}
                <tspan x="0" dy="13">
                  {unit}
                </tspan>
              </text>
            )}
          </svg>
          <div>
            {data.map(({ name, n, rows, color }, i) => (
              <button
                key={name}
                title={name + ' · ' + Math.round((100 * n) / total) + '%'}
                aria-pressed={name === chosen}
                onClick={() => pick(name, rows)}
              >
                <i style={{ background: color || colors[i % 8] }} />
                <span>{name}</span>
                <b>{n}</b>
              </button>
            ))}
          </div>
        </div>
      )}
    </Panel>
  )
}
// Split near half the weight on the longer axis, retaining proportional areas.
function tiles(
  data: Datum[],
  x = 0,
  y = 0,
  w = 100,
  h = 100,
): (Datum & { x: number; y: number; w: number; h: number })[] {
  if (!data.length) return []
  if (data.length === 1) return [{ ...data[0], x, y, w, h }]
  const total = data.reduce((s, d) => s + d.n, 0)
  let n = data[0].n,
    i = 1
  while (i < data.length - 1 && n + data[i].n / 2 < total / 2) n += data[i++].n
  const ratio = n / total,
    a = data.slice(0, i),
    b = data.slice(i)
  return w * 3 > h
    ? [
        ...tiles(a, x, y, w * ratio, h),
        ...tiles(b, x + w * ratio, y, w * (1 - ratio), h),
      ]
    : [
        ...tiles(a, x, y, w, h * ratio),
        ...tiles(b, x, y + h * ratio, w, h * (1 - ratio)),
      ]
}
const brandPalettes = [
  ['#c5f450', '#9d81ff', '#4bdbef', '#ff819c', '#ffbd45', '#51eca7'],
  ['#ff885e', '#48e2be', '#ffcb52', '#719cff', '#ff82c6', '#bd99ff'],
  ['#2551b6', '#ffca42', '#b11762', '#0c7669', '#a87afa', '#ff8e51'],
]
export function Brands({
  names,
  palette,
  setPalette,
  rows,
  pick,
  chosen,
}: {
  names: string[]
  palette: number
  setPalette: (n: number) => void
  rows: Row[]
  pick: Pick
  chosen?: string
}) {
  const [mode, set] = useState('SKU count')
  const data = dataFor(rows, 'brand', (rs) =>
    mode === 'SKU count'
      ? count(rs, 'sku')
      : mode === 'Rework'
        ? sum(rs, (r) => r.rejects.length)
        : mode === 'Turnaround'
          ? mean(rs.map((r) => r.days)) || 0
          : rs.filter((r) =>
              mode === 'Active' ? r.active : r.health === 'Overdue',
            ).length,
  )
  return (
    <Panel
      title="Brand treemap"
      span={6}
      icon={<LayoutDashboard />}
      tools={
        <div className="an-map-controls">
          <select
            aria-label="Brand colors"
            value={palette}
            onChange={(e) => setPalette(Number(e.target.value))}
          >
            <option value="0">Pastels</option>
            <option value="1">Candy</option>
            <option value="2">Jewel</option>
          </select>
          <select
            aria-label="Treemap measure"
            value={mode}
            onChange={(e) => set(e.target.value)}
          >
            {['SKU count', 'Active', 'Overdue', 'Rework', 'Turnaround'].map(
              (m) => (
                <option key={m}>{m}</option>
              ),
            )}
          </select>
        </div>
      }
    >
      <div className="an-map">
        {!data.length ? (
          <Blank />
        ) : (
          tiles(data).map(({ x, y, w, h, name, n, rows }) => {
            const slot = names.indexOf(name) % brandPalettes[palette].length
            const val = mode === 'Turnaround' ? n.toFixed(1) + 'd' : n
            return (
              <button
                key={name}
                aria-pressed={name === chosen}
                onClick={() => pick(name, rows)}
                title={name + ' · ' + val}
                aria-label={name + ' · ' + val}
                style={{
                  left: x + '%',
                  top: y + '%',
                  width: w + '%',
                  height: h + '%',
                  backgroundColor: brandPalettes[palette][slot],
                  color:
                    palette === 2 && [0, 2, 3].includes(slot)
                      ? 'white'
                      : '#081e1c',
                }}
              >
                {w > 7 && h > 12 && (
                  <span>
                    {name}
                    {h > 23 && <strong>{val}</strong>}
                  </span>
                )}
              </button>
            )
          })
        )}
      </div>
    </Panel>
  )
}
export function bins(rows: Row[], from: number, to: number, size = 12) {
  const step = (to - from) / size
  return Array.from({ length: size }, (_, i) =>
    rows.filter(
      (r) =>
        r.p.registered >= from + i * step &&
        r.p.registered < (i === size - 1 ? to : from + (i + 1) * step),
    ),
  )
}
export function Lines({
  values,
  old,
  width = 420,
  height = 104,
  color = 'var(--accent-primary)',
}: {
  values: number[]
  old?: number[]
  width?: number
  height?: number
  color?: string
}) {
  const id = useId(),
    max = Math.max(...values, ...(old || []), 1)
  const x = (_: number, i: number) =>
      old
        ? (width * (i + 0.5)) / values.length
        : (width * i) / (values.length - 1),
    y = (v: number) => height - 3 - ((height - 7) * v) / max
  const path = line<number>().x(x).y(y).curve(curveMonotoneX)
  return (
    <svg
      viewBox={'0 0 ' + width + ' ' + height}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".78" />
          <stop offset=".35" stopColor={color} stopOpacity=".32" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        fill={'url(#' + id + ')'}
        d={area<number>().x(x).y0(height).y1(y).curve(curveMonotoneX)(values)!}
      />
      {old && (
        <path
          stroke="var(--lavender)"
          strokeDasharray="3 4"
          fill="none"
          d={path(old)!}
        />
      )}
      <path
        className="an-beam"
        style={{ color }}
        stroke={color}
        fill="none"
        d={path(values)!}
      />
      {values.map((v, i) =>
        old || i === values.length - 1 ? (
          <circle
            key={i}
            cx={x(v, i)}
            cy={y(v)}
            r={old ? 2.4 : 2}
            fill={color}
            stroke="var(--panel)"
            style={{ strokeWidth: 1 }}
          />
        ) : null,
      )}
    </svg>
  )
}
export function Trend({
  title,
  sets,
  prev,
  measure,
  from,
  to,
  show,
}: {
  title: string
  sets: Row[][]
  prev: Row[][]
  measure: (rs: Row[]) => number
  from: number
  to: number
  show: Pick
}) {
  const values = sets.map(measure),
    old = prev.map(measure)
  return (
    <Panel
      span={6}
      title={title}
      icon={<ChartSpline />}
      tools={<small>━ Current {prev.length > 0 && <em>┄ Previous</em>}</small>}
    >
      <div className="an-trend">
        <Lines values={values} old={prev.length ? old : undefined} />
        {sets.map((rs, i) => {
          const label =
            date(from + (i * (to - from)) / sets.length, true) +
            ' · ' +
            values[i] +
            (prev.length ? ' vs ' + old[i] : '')
          return (
            <button
              key={i}
              data-tip={label}
              aria-label={label}
              onClick={() => show(label, rs)}
            >
              <span>{i % 3 === 0 ? label.split(' · ')[0] : ''}</span>
            </button>
          )
        })}
        <b>{Math.max(...values, ...old)}</b>
      </div>
    </Panel>
  )
}
type Dept = ReturnType<typeof departmentsOf>
export function Workload({
  depts,
  now,
  pick,
  chosen,
  span,
}: {
  depts: Dept
  now: number
  pick: Pick
  chosen?: string
  span?: number
}) {
  const max = Math.max(...depts.map((d) => d.pending.length))
  return (
    <Panel span={span} title="Department workload">
      <div className="an-bars">
        {!max || max < 0 ? (
          <Blank />
        ) : (
          depts
            .filter((d) => d.pending.length)
            .map((d) => {
              const n = d.pending.length,
                late = d.pending.filter((g) => g.due < now).length,
                safe = d.pending.filter((g) => g.due > now + day).length
              return (
                <button
                  key={d.name}
                  aria-pressed={chosen === d.name}
                  title={
                    safe +
                    ' on track · ' +
                    (n - safe - late) +
                    ' due soon · ' +
                    late +
                    ' overdue'
                  }
                  onClick={() => pick(d.name, d.list)}
                >
                  <span>{d.name}</span>
                  <i>
                    <b
                      style={{
                        width: (n / max) * 100 + '%',
                        background:
                          'linear-gradient(90deg,' +
                          signals[0] +
                          ' ' +
                          (safe / n) * 100 +
                          '%,' +
                          signals[1] +
                          ' 0 ' +
                          ((n - late) / n) * 100 +
                          '%,' +
                          signals[2] +
                          ' 0)',
                      }}
                    />
                  </i>
                  <strong>{n}</strong>
                </button>
              )
            })
        )}
      </div>
      <small>On track · Due soon · Overdue</small>
    </Panel>
  )
}
export function Pipeline({
  depts,
  pick,
  chosen,
  now,
}: {
  depts: Dept
  pick: Pick
  chosen?: string
  now: number
}) {
  const [mode, set] = useState('Volume')
  const [focus, highlight] = useState('')
  const uid = useId()
  const nodes = depts
    .map((d) => ({
      ...d,
      n:
        mode === 'Rework'
          ? d.rejects.length
          : mode === 'Turnaround'
            ? d.time
            : mode === 'Overdue'
              ? d.pending.filter((g) => g.due < now).length
              : d.pending.length,
    }))
    .filter((d) => d.n !== undefined)
    .sort((a, b) => b.n! - a.n!)
  return (
    <Panel
      span={6}
      title="Workflow pipeline"
      icon={<Network />}
      tools={
        <div className="an-modes">
          {['Volume', 'Turnaround', 'Overdue', 'Rework'].map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => set(m)}>
              {m}
            </button>
          ))}
        </div>
      }
    >
      {!nodes.length ? (
        <Blank />
      ) : (
        <div className="an-pipe">
          <b>
            {mode === 'Turnaround'
              ? 'Avg. review'
              : mode === 'Rework'
                ? 'Rejections'
                : mode === 'Volume'
                  ? 'Pending'
                  : 'Overdue'}
            <strong>
              {mode === 'Turnaround'
                ? 'Hours'
                : nodes.reduce((n, d) => n + d.n!, 0)}
            </strong>
          </b>
          <svg
            viewBox="0 0 1000 256"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {nodes.map((d, i) => {
              if (!d.n) return null
              const peak = Math.min(44, 212 / nodes.length)
              const weight = (peak * d.n) / nodes[0].n!
              const end = ((i + 0.5) * 256) / nodes.length
              return (
                <g key={d.name} opacity={focus && focus !== d.name ? 0.3 : 1}>
                  <SilkRibbon
                    id={uid + i + 'r'}
                    source="Analytics"
                    target={d.name}
                    gold={chosen === d.name || focus === d.name}
                    start={128 + (end - 128) * 0.33}
                    end={end}
                    width={weight}
                    peak={peak}
                    startScale={0.51}
                    endScale={0.78}
                  />
                </g>
              )
            })}
          </svg>
          <div>
            {nodes.map((d) => {
              const tint = ribbonEnds[d.name]
              const Icon = icons[d.name] || Network
              return (
                <button
                  key={d.name}
                  aria-pressed={chosen === d.name}
                  onClick={() => pick(d.name, d.list)}
                  onMouseEnter={() => highlight(d.name)}
                  onMouseLeave={() => highlight('')}
                  onFocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible'))
                      highlight(d.name)
                  }}
                  onBlur={() => highlight('')}
                  style={{ borderColor: tint }}
                >
                  <Icon size={14} color={tint} />
                  {d.name}
                  <b>{mode === 'Turnaround' ? d.n!.toFixed(1) + 'h' : d.n}</b>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </Panel>
  )
}
