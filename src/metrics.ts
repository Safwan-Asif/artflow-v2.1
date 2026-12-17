import {
  actions,
  day,
  hour,
  stage,
  type Project,
  type Action,
} from './domain.ts'
export const dateInput = (ms: number) =>
  new Date(ms + 3 * hour).toISOString().slice(0, 19)
export function date(ms?: number, short = false) {
  if (!ms) return 'Unavailable'
  return new Date(ms).toLocaleString('en-GB', {
    timeZone: 'Asia/Qatar',
    month: 'short',
    day: 'numeric',
    ...(short ? {} : { year: 'numeric', hour: '2-digit', minute: '2-digit' }),
  })
}
export function duration(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return 'Unknown'
  return ms < 60000
    ? '<1m'
    : ms < hour
      ? Math.floor(ms / 60000) + 'm'
      : (ms >= day ? Math.floor(ms / day) + 'd ' : '') +
        Math.floor((ms % day) / hour) +
        'h'
}
export const modes = ['Workload', 'Overdue', 'Waiting hours'] as const
export type Mode = (typeof modes)[number]
export function weight(a: Action, mode: Mode, now: number) {
  return mode === 'Workload'
    ? 1
    : mode === 'Overdue'
      ? Number(a.gate.due < now)
      : Math.max(0, now - a.gate.start) / hour
}
export function summary(list: Action[], now: number) {
  const hours = list.map((a) => weight(a, 'Waiting hours', now))
  const overdue = list.filter((a) => a.gate.due < now).length
  const total = hours.reduce((a, b) => a + b, 0)
  return {
    projects: new Set(list.map((a) => a.project.id)).size,
    count: list.length,
    overdue,
    within: list.length - overdue,
    average: duration((total * hour) / list.length),
    oldest: duration(Math.max(...hours) * hour),
    total,
  }
}
export function flows(all: Action[], mode: Mode, now: number) {
  const links = new Map<
    string,
    { source: string; target: string; value: number; rows: Action[] }
  >()
  for (const a of all) {
    const value = weight(a, mode, now)
    if (!value) continue
    const source = a.project.category,
      target = a.gate.owner,
      key = source + target
    const link = links.get(key) ?? { source, target, value: 0, rows: [] }
    link.value += value
    link.rows.push(a)
    links.set(key, link)
  }
  return [...links.values()]
}
export type Query = Record<string, string>
export type Filter = (fields: Query) => void
export function portfolio(projects: Project[], q: Query, now: number) {
  const unique = [...new Map(projects.map((p) => [p.id, p])).values()]
  const filtered = unique.filter(
    (p) => !q.category || p.category === q.category,
  )
  const active = filtered.filter((p) => !p.closed && !p.state)
  const all = active.flatMap(actions)
  const matching = all.filter(
    (a) =>
      (!q.department || a.gate.owner === q.department) &&
      (!q.health || weight(a, q.health as Mode, now) > 0),
  )
  const ids = new Set(matching.map((a) => a.project.id))
  const board = filtered.filter(
    (p) =>
      (q.stage ? stage(p) === q.stage : !p.closed && !p.state) &&
      (!(q.department || q.health) || ids.has(p.id)) &&
      (!q.search || searchable(p, q.search)),
  )
  return { filtered, active, all, matching, board }
}
const searchIndex = new WeakMap<Project, string>()
export function searchable(p: Project, term: string) {
  let text = searchIndex.get(p)
  if (text === undefined) {
    text = [
      p.id,
      p.title,
      p.category,
      p.brand,
      p.supplier,
      p.company,
      p.sku,
      ...p.log.map((e) => e.label),
      ...p.items.flatMap((i) => [
        i.name,
        ...i.versions.map((v, j) => v.type + ' v' + (j + 1)),
      ]),
    ]
      .join(' ')
      .toLowerCase()
    searchIndex.set(p, text)
  }
  const clean = term.toLowerCase().trim()
  if (!clean) return true
  return clean.split(/\s+/).every((w) => text.includes(w))
}
export function turnaround(p: Project, now: number) {
  return p.closed &&
    p.received &&
    !p.state &&
    p.closed <= now &&
    p.received > 0 &&
    p.closed >= p.received
    ? (p.closed - p.received) / day
    : undefined
}
export function stats(rows: Project[], now: number, age = false) {
  const nums = rows
    .map((p) => (age ? (now - p.registered) / day : turnaround(p, now)))
    .filter((n): n is number => n !== undefined && Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b)
  const mid = Math.floor(nums.length / 2)
  return {
    avg: nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null,
    median: nums.length
      ? (nums[mid] + nums[Math.floor((nums.length - 1) / 2)]) / 2
      : null,
    oldest: nums.at(-1),
  }
}
export function periods(projects: Project[], now: number, q: Query) {
  const today = Date.parse(dateInput(now).slice(0, 10) + 'T00:00+03:00')
  const period = q.period || '30D'
  let end = now + 1,
    start =
      today -
      ((['7D', '30D', '90D'].includes(period) ? parseInt(period) : 30) - 1) *
        day
  if (period === 'YTD')
    start = Date.parse(dateInput(now).slice(0, 4) + '-01-01T00:00+03:00')
  if (period === 'Custom') {
    start = Date.parse(q.from + 'T00:00+03:00')
    end = Math.min(end, Date.parse(q.to + 'T00:00+03:00') + day)
  }
  if (!(end > start)) return []
  const days = Math.ceil((end - start) / day)
  // Five equal six-day buckets match the compact 30-day chart.
  const size = Math.ceil(days / (period === '30D' ? 5 : 15)) * day
  const eligible = projects.filter((p) => turnaround(p, now) !== undefined)
  const bucket = (a: number, b: number) =>
    eligible.filter((p) => p.closed! >= a && p.closed! < b)
  return Array.from({ length: Math.ceil((days * day) / size) }, (_, i) => {
    const a = start + i * size,
      b = Math.min(a + size, end)
    return {
      label: date(a, true) + (b - a > day ? ' – ' + date(b - 1, true) : ''),
      rows: bucket(a, b),
      previous: bucket(a - days * day, b - days * day),
    }
  })
}
export function ages(active: Project[], now: number) {
  const limits = [0, 1, 3, 7, 14, 30, 60]
  return limits.map((n, i) => ({
    label: i === 6 ? '60+d' : n + '–' + limits[i + 1] + 'd',
    previous: [] as Project[],
    rows: active.filter(
      (p) =>
        now - p.registered >= n * day &&
        now - p.registered < (limits[i + 1] ?? Infinity) * day,
    ),
  }))
}
