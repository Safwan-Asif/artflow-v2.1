import {productLabel} from './productMatch.ts'
import { workflowStart } from './domain.ts'
import { isInternalDesignName, actions, day, hour, stage, type Project, type Gate } from './domain.ts'
import { formatHours, turnaround } from './metrics.ts'

export const unknown = 'Unrecorded'
export const types = {
  artwork: 'Artwork',
  digital_proof: 'Digital proof',
  cromalin: 'Cromalin',
  cylinder_proof: 'Cylinder proof',
}
export const fields = {
  company: 'Company',
  brand: 'Brand',
  sku: 'SKU',
  supplier: 'Supplier',
  type: 'Artwork type',
  category: 'Category',
  product: 'Product category',
  pack: 'Pack size',
  subtype: 'Artwork request',
  format: 'Deliverable',
  status: 'Stage',
  health: 'Deadline',
  ageBand: 'Age',
  priority: 'Priority',
  department: 'Department',
}
export type Field = keyof typeof fields
export type Filters = Partial<Record<Field, string>>
export const ageBands = ['0–3d', '4–7d', '8–14d', '15–30d', '31d+']
export function record(p: Project, now: number) {
  const proofs = p.items.flatMap((i) => i.versions)
  const reviews = proofs
    .flatMap((v) => v.gates)
    .filter((g) => g.status === 'Approved' || g.status === 'Rejected')
  const rejects = reviews.filter((g) => g.status === 'Rejected')
  const fixes = proofs.flatMap((v) => (v.correction ? [v.correction] : []))
  const pending = actions(p).map((a) => a.gate)
  const active = !p.closed && !p.state
  const age = (now - workflowStart(p)) / day
  const due = Math.min(p.deadline, ...pending.map((g) => g.due))
  const health = !active
    ? 'Inactive'
    : due < now
      ? 'Overdue'
      : due <= now + day
        ? 'Due soon'
        : 'On track'
  const wm = p.workflow
  const dims: Record<Field, string[]> = {
    company: [p.company],
    brand: [p.brand],
    sku: [productLabel(p)],
    supplier: [p.supplier],
    category: [p.category],
    type: [wm ? types[wm.workflowType] : proofs[0]?.type || ''],
    subtype: [wm?.workflowType === 'artwork' ? wm.artworkSubtype || '' : ''],
    product: [wm?.productCategory || ''],
    pack: [wm?.packSize || ''],
    format: p.items.map((i) => i.name),
    status: [stage(p)],
    health: [health],
    ageBand: [
      active
        ? ageBands[[4, 8, 15, 31, Infinity].findIndex((n) => age < n)]
        : 'Inactive',
    ],
    priority: [wm?.priority || (p.urgent ? 'Urgent' : 'Normal')],
    department: [...reviews, ...pending, ...fixes].map((g) => g.owner),
  }
  for (const k of Object.keys(fields) as Field[])
    dims[k] = [...new Set(dims[k].map((v) => v?.trim() || unknown))]
  return {
    p,
    dims,
    age,
    active,
    health,
    due,
    pending,
    reviews,
    rejects,
    fixes,
    days: turnaround(p, now),
    revisions: p.items.reduce(
      (n, i) => n + Math.max(0, i.versions.length - 1),
      0,
    ),
  }
}
export type Row = ReturnType<typeof record>
export const matches = (r: Row, f: Filters) =>
  Object.entries(f).every(([k, v]) => !v || r.dims[k as Field].includes(v))
export function groups(rows: Row[], k: Field) {
  const map = new Map<string, Row[]>()
  for (const row of rows)
    for (const name of row.dims[k]) {
      if (!map.has(name)) map.set(name, [])
      map.get(name)!.push(row)
    }
  return [...map].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  )
}
export const count = (rows: Row[], k: Field) =>
  new Set(rows.flatMap((r) => r.dims[k]).filter((v) => v !== unknown)).size
export const sum = (rows: Row[], fn: (r: Row) => number) =>
  rows.reduce((n, r) => n + fn(r), 0)
export const mean = (values: (number | undefined)[]) => {
  const nums = values.filter(
    (v): v is number => v !== undefined && Number.isFinite(v) && v >= 0,
  )
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : undefined
}
export const hours = (g: Gate) =>
  g.end === undefined ? undefined : (g.end - g.start) / hour
export const pct = (a: number, b: number) =>
  b ? Math.round((a * 100) / b) + '%' : '—'
export const duration = (v: number | undefined, unit = 'd') =>
  v === undefined ? '—' : unit === 'h' ? formatHours(v) : +v.toFixed(1) + unit
export const firstPass = (rows: Row[]) => {
  const signed = rows.filter((r) => r.p.signed && r.reviews.length)
  return pct(
    signed.filter((r) => !r.rejects.length && !r.revisions).length,
    signed.length,
  )
}
export function departmentsOf(rows: Row[], owner?: string) {
  return groups(rows, 'department')
    .filter(([name]) => name !== unknown && (!owner || name === owner))
    .map(([name, list]) => {
      const get = (k: 'pending' | 'reviews' | 'rejects' | 'fixes') =>
        list.flatMap((r) => r[k].filter((g) => g.owner === name))
      const pending = get('pending'),
        reviews = get('reviews'),
        rejects = get('rejects'),
        fixes = get('fixes')
      return {
        name,
        list,
        pending,
        reviews,
        rejects,
        fixes,
        time: mean(reviews.map(hours)),
      }
    })
    .sort((a, b) => b.pending.length - a.pending.length)
}
export function csv(data: (string | number)[][]) {
  return data
    .map((row) =>
      row
        .map((value) => {
          const str = String(value)
          return (
            '"' +
            (/^[\s]*[=+@-]/.test(str) ? "'" : '') +
            str.replaceAll('"', '""') +
            '"'
          )
        })
        .join(','),
    )
    .join('\r\n')
}

export const pipelineModes = ['Workload', 'Overdue', 'Avg. Time', 'Rework'] as const
export type PipelineMode = typeof pipelineModes[number]

// The bookends measure workflows. In between, a workflow may have multiple
// review actions, but the drill-down always lists that workflow just once.
export function pipelineMetric(rows: Row[], name: string, mode: PipelineMode, now: number) {
  const signed = name === 'Final Sign-off'
  const endpoint = signed || name === 'Initiated'
  const list: Row[] = []
  const samples: number[] = []
  let overdue = 0
  for (const row of rows) {
    const { p } = row
    if (signed && !p.signed) continue
    const before = samples.length
    if (endpoint) {
      const late = signed ? p.signed! > p.deadline : row.health === 'Overdue'
      if (late) overdue++
      if (mode === 'Workload' || (mode === 'Overdue' && late)) samples.push(1)
      if (mode === 'Rework' && row.rejects.length) samples.push(1)
      if (mode === 'Avg. Time' && (signed || row.active)) {
        const elapsed = ((signed ? p.signed! : now) - workflowStart(p)) / hour
        if (elapsed >= 0) samples.push(elapsed)
      }
    } else {
      for (const gate of row.pending) {
        if (gate.owner !== name) continue
        if (gate.due < now) overdue++
        if (mode === 'Workload' || (mode === 'Overdue' && gate.due < now)) samples.push(1)
      }
      if (mode === 'Rework') {
        for (const gate of row.rejects) if (gate.owner === name) samples.push(1)
      }
      if (mode === 'Avg. Time') {
        for (const gate of row.reviews) {
          const time = hours(gate)
          if (gate.owner === name && time !== undefined && time >= 0) samples.push(time)
        }
      }
    }
    if (samples.length > before) list.push(row)
  }
  return { list, overdue, value: mode === 'Avg. Time' ? duration(mean(samples), 'h') : String(samples.length) }
}

export function hasSupplier(row: Row) {
  const name = row.dims.supplier[0]
  return name !== unknown && !isInternalDesignName(name)
}
