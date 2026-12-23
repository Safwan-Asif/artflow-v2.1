import { workflowStart } from './domain.ts'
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
export type DateFormatSetting = 'DD MMM YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD'
let activeDateFormat: DateFormatSetting = 'DD MMM YYYY'
export function setDateFormat(fmt: DateFormatSetting) {
  activeDateFormat = fmt
}
const shortDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Qatar',
  month: 'short',
  day: 'numeric',
})
const fullDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Qatar',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const fullDateUS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Qatar',
  month: '2-digit',
  day: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const shortDateUS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Qatar',
  month: '2-digit',
  day: '2-digit',
})
const qatarParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Qatar',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
export function date(ms?: number, short = false) {
  if (!ms || !Number.isFinite(ms)) return 'Unavailable'
  if (activeDateFormat === 'MM/DD/YYYY') {
    return (short ? shortDateUS : fullDateUS).format(ms)
  }
  if (activeDateFormat === 'YYYY-MM-DD') {
    const parts = Object.fromEntries(
      qatarParts.formatToParts(ms).map((p) => [p.type, p.value]),
    )
    return short
      ? `${parts.month}-${parts.day}`
      : `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
  }
  return (short ? shortDate : fullDate).format(ms)
}
// Keep numeric inputs for chart scaling, thresholds and calculations.
export function formatHours(hours: number) {
  if (!Number.isFinite(hours) || hours < 0) return 'Unknown'
  if (hours <= 48) return +hours.toFixed(1) + 'h'
  return Math.floor(hours / 24) + (hours % 24 ? '+ Days' : ' Days')
}

export function duration(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return 'Unknown'
  return ms < 60000
    ? '<1m'
    : ms < hour
      ? Math.floor(ms / 60000) + 'm'
      : ms > 48 * hour ? formatHours(ms / hour) : Math.floor(ms / hour) + 'h'
}
export const modes = ['Workload', 'Overdue', 'Waiting Time', 'Rework'] as const
export type Mode = (typeof modes)[number]
// Keep every review decision, including rejections on superseded artwork.
export function rejections(active: Project[]): Action[] {
  return active.flatMap((project) =>
    project.items.flatMap((item) =>
      item.versions.flatMap((version) =>
        version.gates
          .filter((gate) => gate.status === 'Rejected')
          .map((gate) => ({ project, item, gate })),
      ),
    ),
  )
}
export function urgency(a: Action, now: number) {
  const remaining = a.gate.due - now
  return remaining < 0
    ? 'Overdue'
    : remaining <= 24 * hour
      ? 'Due soon'
      : 'Within deadline'
}
export function matchesHealth(a: Action, health: string, now: number) {
  if (!health) return true
  if (health === 'Rework') return a.gate.status === 'Rejected'
  if (health === 'Waiting Time' || health === 'Waiting hours')
    return a.gate.start < now
  return urgency(a, now) === health
}
export function weight(a: Action, mode: Mode, now: number) {
  if (mode === 'Rework') return Number(a.gate.status === 'Rejected')
  return mode === 'Workload'
    ? 1
    : mode === 'Overdue'
      ? Number(a.gate.due < now)
      : Math.max(0, now - a.gate.start) / hour
}
export function summary(list: Action[], now: number) {
  const hours = list.map((a) => weight(a, 'Waiting Time', now))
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
  const scope = categoryScope(projects, q.category)
  return { ...scope, ...boardResults(scope, q, now) }
}
export function categoryScope(projects: Project[], category?: string) {
  const unique = [...new Map(projects.map((p) => [p.id, p])).values()]
  const filtered = unique.filter((p) => !category || p.category === category)
  const active = filtered.filter((p) => !p.closed && !p.state)
  const all = active.flatMap(actions)
  return { filtered, active, all }
}
export function boardResults(
  { filtered, active, all }: ReturnType<typeof categoryScope>,
  q: Query,
  now: number,
) {
  const matching = (q.health === 'Rework' ? rejections(active) : all).filter(
    (a) =>
      (!q.department || a.gate.owner === q.department) &&
      matchesHealth(a, q.health, now),
  )
  const ids = new Set(matching.map((a) => a.project.id))
  const board = filtered.filter(
    (p) =>
      (q.stage ? stage(p) === q.stage : !p.closed && !p.state) &&
      (!(q.department || q.health) || ids.has(p.id)) &&
      (!q.search || searchable(p, q.search)),
  )
  return { matching, board }
}
const searchIndex = new WeakMap<Project, string>()
const searchWords = new WeakMap<Project, string[]>()
export function searchable(p: Project, term: string) {
  let text = searchIndex.get(p)
  let words = searchWords.get(p)
  if (!text || !words) {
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
    words = text.split(/[^a-z0-9]+/i).filter(Boolean)
    searchIndex.set(p, text)
    searchWords.set(p, words)
  }
  const clean = term.toLowerCase().trim()
  if (!clean) return true
  const queryWords = clean.split(/\s+/).filter(Boolean)
  return queryWords.every(
    (qw) => words.some((w) => w.startsWith(qw)) || text.includes(qw),
  )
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
    .map((p) => (age ? (now - workflowStart(p)) / day : turnaround(p, now)))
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
        now - workflowStart(p) >= n * day &&
        now - workflowStart(p) < (limits[i + 1] ?? Infinity) * day,
    ),
  }))
}
