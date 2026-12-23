import { formatHours } from './metrics'
import { GlassPipeline } from './GlassPipeline'
import { workflowStart } from './domain.ts'
import { useId, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Search,
  Table2,
  Sparkles,
  Download,
  RotateCcw,
  TriangleAlert,
  Clock3,
  TrendingUp,
  CircleCheck,
  Layers,
  Box,
  RefreshCw,
  ChartNoAxesColumn,
} from 'lucide-react'
import { current, day, hour, type Project } from './domain'
import type { Open } from './Board'
import { Artwork } from './ProofViewer'
import { date, dateInput } from './metrics'
import {
  ageBands,
  count,
  csv,
  departmentsOf,
  duration,
  fields,
  firstPass,
  groups,
  hours,
  matches,
  mean,
  pct,
  record,
  sum,
  unknown,
  type Row,
  type Filters,
  type Field,
} from './analytics.ts'
import {
  Panel,
  Bars,
  Brands,
  Wheel,
  Lines,
  DepartmentMatrix,
  Trend,
  Workload,
  Blank,
  bins,
  dataFor,
  colors,
  signals,
  type Pick,
} from './AnalyticsCharts'
import './analytics.css'

const tabs = [
  'Overview',
  'Portfolio',
  'Workflows',
  'Departments',
  'Suppliers',
  'Rework',
  'SLA & Ageing',
] as const
type Tab = (typeof tabs)[number]
type Props = {
  projects: Project[]
  now: number
  open: Open
  display: (title: string, projects: Project[]) => void
}
type Measure = (rs: Row[]) => number
const size: Measure = (rs) => rs.length
const rework: Measure = (rs) => sum(rs, (r) => r.rejects.length)
const revisions: Measure = (rs) => sum(rs, (r) => r.revisions)
const distinct =
  (key: Field): Measure =>
  (rs) =>
    count(rs, key)
const isLate = (r: Row) => r.health === 'Overdue'
const fixes = (r: Row) => r.fixes.filter((g) => g.owner === 'Supplier')
const pendingFix = (r: Row) =>
  r.pending.some((g) => g.owner === 'Supplier') &&
  fixes(r).some((g) => g.status === 'Pending')
const average = (rs: Row[]) => duration(mean(rs.map((r) => r.days)))
const growth = (n: number, before: number) =>
  before
    ? (n > before ? '+' : '') + Math.round((100 * (n - before)) / before) + '%'
    : '—'
const top = (rs: Row[], key: Field, m: Measure = size) =>
  dataFor(rs, key, m).find((d) => d.name !== unknown)?.name || '—'
const exportTable = (
  title: string,
  header: string[],
  body: (string | number)[][],
) => {
  const url = URL.createObjectURL(
    new Blob(['\uFEFF' + csv([header, ...body])], {
      type: 'text/csv;charset=utf-8',
    }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'ARTFLOW-' + title + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
type TableRow = { cells: (number | string)[]; select: () => void }
function sortableCell(cell: number | string) {
  const text = String(cell)
  const days = /^(\d+)(\+?) Days$/.exec(text)
  if (days) return String(Number(days[1]) * 240 + (days[2] ? 1 : 0))
  return /^\d+(\.\d+)?h$/.test(text) ? String(Math.round(parseFloat(text) * 10)) : text
}

function Table({
  header,
  body,
  title,
  defaultOpen = false,
}: {
  header: string[]
  body: TableRow[]
  title: string
  defaultOpen?: boolean
}) {
  const [expanded, setExpanded] = useState(defaultOpen)
  const [sort, order] = useState({ col: -1, dir: 1 })
  const [search, find] = useState('')
  const panelId = useId()
  const q = search.trim().toLowerCase()
  const visible = q
    ? body.filter((r) => r.cells.join(' ').toLowerCase().includes(q))
    : [...body]
  if (sort.col >= 0)
    visible.sort(
      (a, b) =>
        sort.dir *
        sortableCell(a.cells[sort.col]).localeCompare(
          sortableCell(b.cells[sort.col]),
          'en',
          { numeric: true },
        ),
    )
  const isNumCol = (col: number) =>
    body.length > 0 && body.every((r) => typeof r.cells[col] === 'number')
  return (
    <div className="an-panel an-table" data-open={expanded}>
      <button
        type="button"
        className="an-table-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="an-table-lead">
          <span className="an-table-icon" aria-hidden="true">
            <Table2 />
          </span>
          <span className="an-table-title">{title}</span>
          <span className="an-table-count">
            {q ? `${visible.length} / ${body.length}` : body.length}
          </span>
        </span>
        <span className="an-table-action">
          <span>{expanded ? 'Hide records' : 'Show records'}</span>
          <ChevronDown className="an-table-chevron" aria-hidden="true" />
        </span>
      </button>
      <div
        id={panelId}
        className="an-table-collapse"
        data-open={expanded}
        aria-hidden={!expanded}
      >
        <div className="an-table-collapse-inner" inert={!expanded}>
          <div className="an-table-toolbar">
            <label className="an-table-search">
              <Search aria-hidden="true" />
              <input
                type="search"
                aria-label={'Search ' + title}
                placeholder="Search records…"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </label>
            <small className="an-table-meta">
              Showing {visible.length} of {body.length}
            </small>
          </div>
          <div className="an-table-scroll">
            <table>
              <thead>
                <tr>
                  {header.map((s, col) => {
                    const activeSort = sort.col === col
                    return (
                      <th
                        key={s}
                        className={isNumCol(col) ? 'is-num' : undefined}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            order({
                              col,
                              dir: activeSort ? -sort.dir : 1,
                            })
                          }
                        >
                          <span>{s}</span>
                          {activeSort &&
                            (sort.dir === 1 ? (
                              <ArrowUp aria-hidden="true" />
                            ) : (
                              <ArrowDown aria-hidden="true" />
                            ))}
                        </button>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {visible.map(({ cells, select }, i) => (
                  <tr key={i} onClick={select}>
                    {cells.map((c, j) => (
                      <td
                        key={j}
                        className={isNumCol(j) ? 'is-num' : undefined}
                      >
                        {j ? (
                          c
                        ) : (
                          <button type="button" className="an-table-primary">
                            {c}
                          </button>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && <Blank />}
          </div>
        </div>
      </div>
    </div>
  )
}

export default function Analytics({ projects, now, open, display }: Props) {
  const [tab, setTab] = useState<Tab>('Overview')
  const [filters, set] = useState<Filters>({})
  const [period, range] = useState('30')
  const [start, setStart] = useState(dateInput(now - 29 * day).slice(0, 10))
  const [end, setEnd] = useState(dateInput(now).slice(0, 10))
  const all = useMemo(
    () => projects.map((p) => record(p, now)),
    [projects, now],
  )
  const custom = period === 'custom'
  const from = custom
    ? Date.parse(start + 'T00:00:00+03:00')
    : period === 'all'
      ? all.reduce((n, r) => Math.min(n, workflowStart(r.p)), now - 1)
      : now - Number(period) * day
  const to = custom
    ? Math.min(now + 1, Date.parse(end + 'T00:00:00+03:00') + day)
    : now + 1
  const valid = from < to
  const scope = all.filter((r) => matches(r, filters))
  const rows = scope.filter(
    (r) => workflowStart(r.p) >= from && workflowStart(r.p) < to,
  )
  const prev =
    period === 'all'
      ? []
      : scope.filter(
          (r) => workflowStart(r.p) >= 2 * from - to && workflowStart(r.p) < from,
        )
  const sets = bins(rows, from, to),
    prior = period === 'all' ? [] : bins(prev, 2 * from - to, from)
  const change = (key: Field, name: string) =>
    set((f) => ({ ...f, [key]: f[key] === name ? '' : name }))
  const pick =
    (k: Field): Pick =>
    (name) =>
      change(k, name)
  const show: Pick = (name, list) =>
    display(
      name,
      list.map((r) => r.p),
    )
  const active = rows.filter((r) => r.active),
    late = rows.filter(isLate),
    signed = rows.filter((r) => r.p.signed),
    rejected = rows.filter((r) => r.rejects.length)
  const depts = departmentsOf(rows, filters.department)
  const critical = active
    .filter((r) => r.health !== 'On track')
    .sort((a, b) => a.due - b.due)
  const health = ['On track', 'Due soon', 'Overdue'].map((name, i) => {
    const rs = active.filter((r) => r.health === name)
    return { name, rows: rs, n: rs.length, color: signals[i] }
  })
  const onTime = pct(active.length - late.length, active.length)
  const lateGates = depts.flatMap((d) => d.pending).filter((g) => g.due < now)
  const busiest = depts[0]?.pending.length
    ? depts
        .filter((d) => d.pending.length === depts[0].pending.length)
        .map((d) => d.name)
        .join(' + ')
    : '—'
  const mostRejected =
    depts
      .filter((d) => d.rejects.length)
      .sort((a, b) => b.rejects.length - a.rejects.length)[0]?.name || '—'
  const corrections = rows.flatMap(fixes)
  const corrected = corrections.filter((g) => g.end !== undefined)
  const fastestGrowth = groups(rows, 'brand')
    .filter(([name]) => name !== unknown)
    .map(([name, rs]) => ({
      name,
      delta:
        count(rs, 'sku') -
        count(
          prev.filter((r) => r.dims.brand.includes(name)),
          'sku',
        ),
    }))
    .sort((a, b) => b.delta - a.delta)[0]
  const insights: Record<Tab, [string, string][]> = {
    Overview: [
      [
        'Approval growth',
        growth(signed.length, prev.filter((r) => r.p.signed).length),
      ],
      ['Avg. turnaround', average(rows)],
      ['First-pass approval', firstPass(rows)],
      ['Most pending', busiest],
    ],
    Portfolio: [
      [
        'Largest SKU gain',
        period !== 'all' && fastestGrowth?.delta > 0 ? fastestGrowth.name : '—',
      ],
      ['Most active SKU', top(active, 'sku')],
      ['Most rework', top(rows, 'brand', rework)],
      ['SKU growth', growth(count(rows, 'sku'), count(prev, 'sku'))],
    ],
    Workflows: [
      ['Volume growth', growth(rows.length, prev.length)],
      ['Leading type', top(rows, 'type')],
      ['Avg. turnaround', average(rows)],
      ['First pass', firstPass(rows)],
    ],
    Departments: [
      ['Most pending', busiest],
      [
        'Avg. review',
        duration(mean(depts.flatMap((d) => d.reviews.map(hours))), 'h'),
      ],
      ['Most rejections', mostRejected],
      ['Late actions', String(lateGates.length)],
    ],
    Suppliers: [
      ['Most workflows', top(rows, 'supplier')],
      ['Avg. correction', duration(mean(corrected.map(hours)), 'h')],
      [
        'On-time corrections',
        pct(corrected.filter((g) => g.end! <= g.due).length, corrected.length),
      ],
      ['Awaiting supplier', String(rows.filter(pendingFix).length)],
    ],
    Rework: [
      ['Rejection events', String(rework(rows))],
      ['Most rejections', mostRejected],
      ['Most revised SKU', top(rows, 'sku', revisions)],
      [
        'Avg. correction',
        duration(mean(rows.flatMap((r) => r.fixes.map(hours))), 'h'),
      ],
    ],
    'SLA & Ageing': [
      ['Within deadline', onTime],
      [
        'Oldest open',
        active.length ? duration(Math.max(...active.map((r) => r.age))) : '—',
      ],
      ['Due soon', String(health[1].n)],
      ['Late actions', String(lateGates.length)],
    ],
  }
  type Card = [string, Row[], Measure?]
  const activeCard: Card = ['Active workflows', active],
    skuCard: Card = ['Master SKUs', rows, distinct('sku')],
    lateCard: Card = ['Overdue', late],
    signedCard: Card = ['Final sign-offs', signed],
    reworkCard: Card = ['Rework events', rejected, rework]
  const cards: Record<Tab, Card[]> = {
    Overview: [skuCard, activeCard, signedCard, lateCard, reworkCard],
    Portfolio: [
      skuCard,
      ['Brands', rows, distinct('brand')],
      ['Companies', rows, distinct('company')],
      ...['New', 'Modify'].map((v): Card => [
        v === 'New' ? 'New art SKUs' : 'Modified SKUs',
        rows.filter((r) => r.dims.subtype.includes(v)),
        distinct('sku'),
      ]),
      ['Active suppliers', active, distinct('supplier')],
    ],
    Workflows: [
      ['Registered', rows],
      activeCard,
      signedCard,
      ['Closed', rows.filter((r) => r.p.closed)],
      ['Held / cancelled', rows.filter((r) => r.p.state)],
    ],
    Departments: [
      'Pending',
      'Approved',
      'Rejected',
      'Overdue',
      'Reviewers',
    ].map((name): Card => {
      const gates = (r: Row) =>
        (name === 'Pending' || name === 'Overdue'
          ? r.pending
          : r.reviews
        ).filter(
          (g) =>
            (!filters.department || g.owner === filters.department) &&
            (name === 'Overdue'
              ? g.due < now
              : name === 'Reviewers'
                ? !!g.reviewer
                : g.status === name),
        )
      return [
        name,
        rows.filter((r) => gates(r).length),
        (rs) =>
          name === 'Reviewers'
            ? new Set(rs.flatMap((r) => gates(r).map((g) => g.reviewer))).size
            : sum(rs, (r) => gates(r).length),
      ]
    }),
    Suppliers: [
      ['Suppliers', rows, distinct('supplier')],
      ['Active suppliers', active, distinct('supplier')],
      ['With corrections', rows.filter((r) => fixes(r).length)],
      ['Pending fixes', rows.filter(pendingFix)],
      [
        'Late fixes',
        rows.filter(
          (r) =>
            pendingFix(r) &&
            fixes(r).some((g) => g.status === 'Pending' && g.due < now),
        ),
      ],
    ],
    Rework: [
      reworkCard,
      ['Affected SKUs', rejected, distinct('sku')],
      ['Revisions', rows.filter((r) => r.revisions), revisions],
      ['Repeat rejections', rows.filter((r) => r.rejects.length > 1)],
      ['Open rework', rows.filter((r) => r.dims.status.includes('Rework'))],
    ],
    'SLA & Ageing': [
      activeCard,
      ['On track', health[0].rows],
      ['Due in 24h', health[1].rows],
      lateCard,
      ['Open 15+ days', active.filter((r) => r.age >= 15)],
    ],
  }
  const chart = (
    key: Field,
    title: string,
    kind = 'bars',
    span = 3,
    list = rows,
    m: Measure = size,
    format?: (value: number) => string,
  ) => {
    const attrs = {
      title,
      span,
      chosen: filters[key],
      data: dataFor(list, key, m),
      pick: pick(key),
    }
    return kind === 'bars' ? (
      <Bars {...attrs} format={format} />
    ) : (
      <Wheel {...attrs} solid={kind === 'pie'} />
    )
  }
  const trend = (title: string, measure: Measure = size) => (
    <Trend {...{ title, sets, prev: prior, measure, from, to, show }} />
  )
  const brandNames = useMemo(
    () =>
      groups(all, 'brand')
        .sort(
          (a, b) =>
            count(b[1], 'sku') - count(a[1], 'sku') || a[0].localeCompare(b[0]),
        )
        .map(([name]) => name),
    [all],
  )
  const brands = (
    <Brands
      names={brandNames}
      rows={rows}
      pick={pick('brand')}
      chosen={filters.brand}
    />
  )
  const sla = (
    <Wheel
      title="SLA compliance"
      unit="Within deadline"
      center={onTime}
      data={health}
      chosen={filters.health}
      pick={pick('health')}
    />
  )
  const deptProps = {
    depts,
    now,
    pick: pick('department'),
    chosen: filters.department,
  }
  const risk = (
    <Panel
      title="At risk & stuck"
      icon={<TriangleAlert />}
      tools={
        <button onClick={() => show('At risk & stuck', critical)}>
          View all <ArrowUpRight />
        </button>
      }
    >
      <div className="an-risk">
        {!critical.length ? (
          <Blank />
        ) : (
          critical.slice(0, 3).map((r) => (
            <div className="risk-entry" key={r.p.id}>
              <Artwork project={r.p} proof={current(r.p.items[0])} />
              <button onClick={() => open(r.p, true)}>
              <span>
                {r.p.title}
                <small>
                  {r.pending.find((g) => g.due === r.due)?.owner ||
                    'Project deadline'}
                </small>
              </span>
              <b>
                {isLate(r)
                  ? formatHours(now - r.due > 48 * hour ? (now - r.due) / hour : Math.ceil((now - r.due) / hour)) + ' late'
                  : 'Due soon'}
              </b>
            </button></div>
          ))
        )}
      </div>
    </Panel>
  )
  const deptChart = (
    title: string,
    metric: (d: (typeof depts)[number]) => number,
    span = 4,
    format?: (value: number) => string,
  ) => (
    <Bars
      format={format}
      title={title}
      data={depts
        .map((d) => ({ name: d.name, n: metric(d), rows: d.list }))
        .filter((d) => d.n > 0)
        .sort((a, b) => b.n - a.n)}
      span={span}
      pick={pick('department')}
      chosen={filters.department}
    />
  )
  const matrix = (a: Field, b: Field) => {
    const source = tab === 'Rework' ? rejected : rows
    const cols = groups(source, b).map(([v]) => v)
    if (!source.length) return null
    return (
      <Panel
        title={
          fields[a] +
          ' × ' +
          fields[b] +
          (tab === 'Rework' ? ' · rejected workflows' : ' · workflows')
        }
        span={12}
      >
        <div className="an-matrix">
          <table>
            <thead>
              <tr>
                <th>{fields[a]}</th>
                {cols.map((v) => (
                  <th key={v}>{v}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups(source, a).map(([name, list]) => (
                <tr key={name}>
                  <th>{name}</th>
                  {cols.map((v) => {
                    const n = list.filter((r) => r.dims[b].includes(v)).length
                    return (
                      <td key={v}>
                        <button
                          disabled={!n}
                          style={{
                            background:
                              'rgba(42,194,151,' +
                              (n / list.length) * 0.64 +
                              ')',
                          }}
                          onClick={() => set({ ...filters, [a]: name, [b]: v })}
                        >
                          {n || '–'}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    )
  }
  let header = [
    'Workflow',
    'Reference',
    'SKU',
    'Brand',
    'Supplier',
    'Artwork type',
    'Stage',
    'Rejections',
    'Deadline',
    'Turnaround',
  ]
  let body: TableRow[] = rows.map((r) => ({
    cells: [
      r.p.title,
      r.p.workflow?.referenceCode || r.p.id,
      r.p.sku || unknown,
      r.p.brand || unknown,
      r.p.supplier || unknown,
      r.dims.type[0],
      r.dims.status[0],
      r.rejects.length,
      date(r.due),
      duration(r.days),
    ],
    select: () => open(r.p, true),
  }))
  if (tab === 'Portfolio' && !filters.sku) {
    header = [
      'SKU',
      'Brand',
      'Company',
      'Workflows',
      'Suppliers',
      'Revisions',
      'Avg. turnaround',
      'Active',
    ]
    body = groups(rows, 'sku').map(([sku, list]) => ({
      cells: [
        sku,
        list[0].dims.brand[0],
        list[0].dims.company[0],
        list.length,
        count(list, 'supplier'),
        revisions(list),
        average(list),
        list.filter((r) => r.active).length,
      ],
      select: () => change('sku', sku),
    }))
  } else if (tab === 'Suppliers') {
    header = [
      'Supplier',
      'Jobs',
      'First pass',
      'Corrections',
      'Avg. correction',
      'Pending',
      'Late',
      'Active',
    ]
    body = groups(rows, 'supplier').map(([name, list]) => {
      const gs = list.flatMap(fixes)
      return {
        cells: [
          name,
          list.length,
          firstPass(list),
          gs.length,
          duration(mean(gs.map(hours)), 'h'),
          list.filter(pendingFix).length,
          list.filter(
            (r) =>
              pendingFix(r) &&
              fixes(r).some((g) => g.status === 'Pending' && g.due < now),
          ).length,
          list.filter((r) => r.active).length,
        ],
        select: () => show(name, list),
      }
    })
  } else if (tab === 'Departments') {
    header = [
      'Department',
      'Pending',
      'Late',
      'Reviews',
      'Avg. review',
      'Approval rate',
      'Rejected',
      'Corrections',
    ]
    body = depts.map((d) => ({
      cells: [
        d.name,
        d.pending.length,
        d.pending.filter((g) => g.due < now).length,
        d.reviews.length,
        duration(d.time, 'h'),
        pct(d.reviews.length - d.rejects.length, d.reviews.length),
        d.rejects.length,
        d.fixes.length,
      ],
      select: () => show(d.name, d.list),
    }))
  } else if (tab === 'Rework') {
    header = [
      'Workflow',
      'SKU',
      'Version',
      'Rejected by',
      'Reviewer',
      'Date',
      'Correction owner',
      'Review note',
    ]
    body = rejected.flatMap((r) =>
      r.p.items.flatMap((item, j) =>
        item.versions.flatMap((v, i) =>
          v.gates
            .filter((g) => g.status === 'Rejected')
            .map((g) => ({
              cells: [
                r.p.title,
                r.p.sku || unknown,
                i + 1,
                g.owner,
                g.reviewer || '—',
                date(g.end),
                v.correction?.owner || '—',
                r.p.log
                  .find(
                    (l) =>
                      l.at === g.end &&
                      (l.item === undefined || l.item === j) &&
                      l.label.startsWith(g.owner + ' rejected'),
                  )
                  ?.label.split(' — ')
                  .slice(1)
                  .join(' — ') || '—',
              ],
              select: () => open(r.p, true),
            })),
        ),
      ),
    )
  } else if (tab === 'SLA & Ageing') {
    header = [
      'Workflow',
      'SKU',
      'Age',
      'Deadline',
      'Status',
      'Next owner',
      'Actions',
      'Late actions',
    ]
    body = [...active]
      .sort((a, b) => a.due - b.due)
      .map((r) => ({
        cells: [
          r.p.title,
          r.p.sku || unknown,
          duration(r.age),
          date(r.due),
          r.health,
          r.pending[0]?.owner || '—',
          r.pending.length,
          r.pending.filter((g) => g.due < now).length,
        ],
        select: () => open(r.p, true),
      }))
  }
  const primary: Field[] = ['company', 'brand', 'sku', 'supplier', 'type']
  const selector = (k: Field) => (
    <select
      key={k}
      aria-label={fields[k]}
      value={filters[k] || ''}
      onChange={(e) => {
        change(k, e.target.value)
        e.currentTarget.closest('details')?.removeAttribute('open')
      }}
    >
      <option value="">
        All{' '}
        {(
          {
            company: 'companies',
            brand: 'brands',
            sku: 'SKUs',
            supplier: 'suppliers',
            type: 'types',
          } as Record<string, string>
        )[k] || fields[k].toLowerCase()}
      </option>
      {groups(all, k).map(([s]) => (
        <option key={s}>{s}</option>
      ))}
    </select>
  )
  const selected = Object.keys(filters).filter(
    (k) => filters[k as Field],
  ) as Field[]
  return (
    <div className="analytics">
      <div className="an-title">
        <h2>Analytics</h2>
        <button
          disabled={!body.length}
          onClick={() =>
            exportTable(
              tab,
              header,
              body.map((r) => r.cells),
            )
          }
        >
          <Download />
          Export CSV
        </button>
      </div>
      <div className="an-insights">
        <h3>
          <Sparkles />
          Performance
          <br /> Insights
        </h3>
        {insights[tab].map(([key, value], i) => {
          const Icon = [TrendingUp, Clock3, CircleCheck, TriangleAlert][i]
          return (
            <div key={key}>
              <Icon />
              <span>
                <b title={value}>{value}</b>
                <small>{key}</small>
              </span>
            </div>
          )
        })}
      </div>
      <div className="an-tabs">
        {tabs.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="an-filters">
        <select
          aria-label="Project start period"
          value={period}
          onChange={(e) => range(e.target.value)}
        >
          {[7, 30, 90, 365].map((n) => (
            <option value={n} key={n}>
              Last {n} days
            </option>
          ))}
          <option value="all">All time</option>
          <option value="custom">Custom dates</option>
        </select>
        {primary.map(selector)}
        <details>
          <summary>More filters</summary>
          <div>
            {(Object.keys(fields) as Field[])
              .filter((k) => !primary.includes(k))
              .map((k) => (
                <label key={k}>
                  {fields[k]}
                  {selector(k)}
                </label>
              ))}
          </div>
        </details>
        <button
          onClick={() => {
            set({})
            range('30')
          }}
        >
          <RotateCcw /> Reset
        </button>
      </div>
      {custom && (
        <div className="an-chips">
          Registered{' '}
          <input
            aria-label="From"
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />{' '}
          to{' '}
          <input
            aria-label="To"
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </div>
      )}
      {!!selected.length && (
        <div className="an-chips">
          {selected.map((k) => (
            <button key={k} onClick={() => change(k, '')}>
              {fields[k]} · {filters[k]} ×
            </button>
          ))}
        </div>
      )}
      {!rows.length ? (
        <div className="an-panel an-blank">
          {valid
            ? 'No matching workflows. Change or reset your filters.'
            : 'Check the project start dates.'}
        </div>
      ) : (
        <>
          <div className="an-cards">
            {cards[tab].map(([name, list, measure = size], i) => {
              const Icon = [
                Box,
                Layers,
                CircleCheck,
                TriangleAlert,
                RefreshCw,
                ChartNoAxesColumn,
              ][i]
              const tint = [
                colors[2],
                colors[0],
                signals[0],
                signals[2],
                colors[3],
                colors[1],
              ][i]
              const included = new Set(list)
              return (
                <button
                  key={name}
                  className="an-panel"
                  style={{ '--tint': tint } as React.CSSProperties}
                  disabled={!list.length}
                  title={
                    name + ' · View contributing workflows by project start date'
                  }
                  onClick={() => show(name, list)}
                >
                  <span>
                    <Icon />
                    {name}
                  </span>
                  <b>{measure(list)}</b>
                  <Lines
                    values={sets.map((rs) =>
                      measure(rs.filter((r) => included.has(r))),
                    )}
                    width={105}
                    height={35}
                    color={tint}
                  />
                </button>
              )
            })}
          </div>
          <div className="an-grid" key={tab}>
            {tab === 'Overview' && (
              <>
                <GlassPipeline rows={rows} now={now} chosen={filters.department} show={show} />
                {sla}
                {risk}
                {brands}
                {trend('Workflow volume')}
                {chart('company', 'Company share', 'donut')}
                {chart('type', 'Artwork type', 'pie')}
                <Workload {...deptProps} />
                {chart('supplier', 'Supplier volume')}
              </>
            )}
            {tab === 'Portfolio' && (
              <>
                {brands}
                {trend('Distinct SKUs by project start', distinct('sku'))}
                {chart(
                  'company',
                  'Company share',
                  'donut',
                  3,
                  rows,
                  distinct('sku'),
                )}
                {chart('product', 'Product category', 'pie')}
                {chart('format', 'Deliverables')}
                {chart(
                  'subtype',
                  'New vs modified',
                  'donut',
                  3,
                  rows.filter((r) => r.dims.type.includes('Artwork')),
                )}
                {chart('sku', 'Most revised SKUs', 'bars', 6, rows, revisions)}
                {chart(
                  'pack',
                  'Pack sizes',
                  'bars',
                  6,
                  rows.filter((r) => r.p.workflow?.packSize),
                )}
                {matrix('brand', 'company')}
                {matrix('brand', 'supplier')}
              </>
            )}
            {tab === 'Workflows' && (
              <>
                <DepartmentMatrix depts={depts} now={now} show={show} />
                {trend('Projects')}
                {chart('type', 'Artwork type', 'pie')}
                {chart('category', 'Channels')}
                {chart('priority', 'Priority', 'donut')}
                {chart('status', 'Current stage')}
              </>
            )}
            {tab === 'Departments' && (
              <>
                <Workload {...deptProps} span={6} />
                {trend('Review decisions', (rs) =>
                  sum(
                    rs,
                    (r) =>
                      r.reviews.filter(
                        (g) =>
                          !filters.department || g.owner === filters.department,
                      ).length,
                  ),
                )}
                {deptChart(
                  'Avg. review time',
                  (d) => d.time || 0,
                  4,
                  formatHours,
                )}
                {deptChart(
                  'Overdue actions',
                  (d) => d.pending.filter((g) => g.due < now).length,
                )}
                {deptChart('Rejected reviews', (d) => d.rejects.length)}
              </>
            )}
            {tab === 'Suppliers' && (
              <>
                {chart('supplier', 'Workflow share', 'donut', 6)}
                {trend('Supplier corrections', (rs) =>
                  sum(rs, (r) => fixes(r).length),
                )}
                {chart(
                  'supplier',
                  'Avg. correction time',
                  'bars',
                  4,
                  rows,
                  (rs) => mean(rs.flatMap(fixes).map(hours)) || 0,
                  formatHours,
                )}
                {chart(
                  'supplier',
                  'Pending corrections',
                  'bars',
                  4,
                  rows.filter(pendingFix),
                )}
                {chart(
                  'supplier',
                  'First-pass approval %',
                  'bars',
                  4,
                  rows,
                  (rs) => parseInt(firstPass(rs)) || 0,
                )}
                {matrix('supplier', 'brand')}
                {matrix('supplier', 'type')}
              </>
            )}
            {tab === 'Rework' && (
              <>
                {deptChart(
                  'Rejections by reviewer department',
                  (d) => d.rejects.length,
                  6,
                )}
                {trend('Rejection events', rework)}
                {chart('brand', 'Rejections by brand', 'bars', 4, rows, rework)}
                {chart('type', 'Rejections by type', 'pie', 4, rows, rework)}
                {chart('sku', 'Revisions by SKU', 'bars', 4, rows, revisions)}
                {matrix('supplier', 'brand')}
              </>
            )}
            {tab === 'SLA & Ageing' && (
              <>
                {sla}
                {risk}
                <Bars
                  span={6}
                  title="Open workflow age"
                  data={dataFor(active, 'ageBand').sort(
                    (a, b) =>
                      ageBands.indexOf(a.name) - ageBands.indexOf(b.name),
                  )}
                  pick={pick('ageBand')}
                  chosen={filters.ageBand}
                />
                {deptChart(
                  'Overdue actions',
                  (d) => d.pending.filter((g) => g.due < now).length,
                  6,
                )}
                {trend(
                  'Currently overdue by project start',
                  (rs) => rs.filter(isLate).length,
                )}
              </>
            )}
          </div>
          {filters.sku && (
            <div className="an-panel an-profile">
              <Artwork
                project={rows[0].p}
                proof={current(rows[0].p.items[0])}
              />
              <div>
                <h3>
                  {filters.sku} · {rows[0].p.title}
                </h3>
                {rows[0].dims.company[0]} · {rows[0].dims.brand[0]} ·{' '}
                {rows.length} workflows · {revisions(rows)} revisions ·{' '}
                {average(rows)} turnaround
                <small style={{ display: 'block' }}>
                  {groups(rows, 'supplier')
                    .map(([s]) => s)
                    .join(', ')}{' '}
                  · {rows[0].dims.product[0]} · {rows[0].dims.pack[0]} ·{' '}
                  {firstPass(rows)} first pass
                </small>
              </div>
              <button onClick={() => show(filters.sku!, rows)}>
                Workflow history <ArrowUpRight />
              </button>
            </div>
          )}
          <Table
            key={tab + header[0]}
            header={header}
            body={body}
            title={
              tab === 'Portfolio' && !filters.sku
                ? 'SKU portfolio'
                : tab + ' records'
            }
          />
        </>
      )}
      <details className="an-notes">
        <summary>
          {rows.length} workflows by project start date · Metric definitions
        </summary>
        <p>
          Dates use Qatar time. All charts and sparklines group workflows by
          project start date and show their current outcomes. Growth compares the
          previous equal period. A dash indicates insufficient data. SKU totals
          use distinct recorded codes. New and modified refer to artwork
          requests.
        </p>
        <p>
          SLA shows active workflows without a missed project or pending action
          deadline. Due soon means within 24 hours. Department filters select
          workflows involving that team. Department charts count individual
          actions and completed reviews. Matrix SLA measures the percentage of pending tasks within deadline. The pipeline shows parallel actions
          across teams.
        </p>
        <p>
          Turnaround runs from receipt to closure. First pass counts signed
          workflows with recorded reviews and no rejections or revisions. Rework
          counts each rejected gate. Supplier correction times use completed
          corrections explicitly assigned to Supplier. Review notes are free
          text.
        </p>
      </details>
    </div>
  )
}
