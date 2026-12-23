import {
  actions,
  day,
  displayVersion,
  hour,
  stage,
  workflowStart,
  type Entry,
  type Gate,
  type Owner,
  type Project,
} from './domain.ts'
import type { NotificationPrefs } from './account.ts'
import { date as formatDate, duration } from './metrics.ts'

export type NotificationCategory =
  | 'approval'
  | 'rejection'
  | 'overdue'
  | 'submission'
  | 'signoff'
  | 'update'

export type NotificationFilter = 'all' | 'unread' | 'action' | 'approvals'
export type NotificationBucketName = 'Today' | 'Yesterday' | 'Earlier'

export type NotificationReadState = {
  readIds: string[]
  dismissedIds: string[]
  lastMarkedAllReadAt: number
}

export type NotificationItem = {
  id: string
  projectId: string
  project: Project
  category: NotificationCategory
  title: string
  actor: string
  at: number
  item?: number
  version?: number
  unread: boolean
  needsAction: boolean
}

export type NotificationStack = {
  key: string
  projectId: string
  project: Project
  items: NotificationItem[]
  latestAt: number
  unreadCount: number
  needsActionCount: number
  topCategory: NotificationCategory
}

export type NotificationBucket = {
  name: NotificationBucketName
  stacks: NotificationStack[]
}

const MAX_STORED_IDS = 300
const QATAR_OFFSET = 3 * hour

export function emptyReadState(): NotificationReadState {
  return { readIds: [], dismissedIds: [], lastMarkedAllReadAt: 0 }
}

export function notificationStorageKey(profile: string) {
  return 'artflow-notif-v1:' + profile
}

export function readNotificationState(profile: string): NotificationReadState {
  try {
    const raw = localStorage.getItem(notificationStorageKey(profile))
    if (!raw) return emptyReadState()
    const parsed = JSON.parse(raw) as Partial<NotificationReadState>
    return {
      readIds: Array.isArray(parsed.readIds)
        ? parsed.readIds.filter((x): x is string => typeof x === 'string').slice(-MAX_STORED_IDS)
        : [],
      dismissedIds: Array.isArray(parsed.dismissedIds)
        ? parsed.dismissedIds.filter((x): x is string => typeof x === 'string').slice(-MAX_STORED_IDS)
        : [],
      lastMarkedAllReadAt:
        typeof parsed.lastMarkedAllReadAt === 'number' &&
        Number.isFinite(parsed.lastMarkedAllReadAt)
          ? parsed.lastMarkedAllReadAt
          : 0,
    }
  } catch {
    return emptyReadState()
  }
}

export function saveNotificationState(
  profile: string,
  state: NotificationReadState,
) {
  try {
    localStorage.setItem(
      notificationStorageKey(profile),
      JSON.stringify({
        readIds: state.readIds.slice(-MAX_STORED_IDS),
        dismissedIds: state.dismissedIds.slice(-MAX_STORED_IDS),
        lastMarkedAllReadAt: state.lastMarkedAllReadAt,
      }),
    )
  } catch {
    // ignore storage quota errors
  }
}

export function classifyEntry(entry: Entry): {
  category: NotificationCategory
  needsAction: boolean
} {
  const lower = entry.label.toLowerCase()
  if (
    lower.includes('reject') ||
    lower.includes('declin') ||
    lower.includes('rework') ||
    lower.includes('revision requested')
  ) {
    return { category: 'rejection', needsAction: true }
  }
  if (lower.includes('final sign-off') || lower.includes('signed off')) {
    return { category: 'signoff', needsAction: false }
  }
  if (lower.includes('approved')) {
    return { category: 'approval', needsAction: false }
  }
  if (
    lower.includes('initiated') ||
    lower.includes('uploaded') ||
    lower.includes('shared') ||
    lower.includes('requested review') ||
    lower.includes('revised') ||
    lower.includes('submitted')
  ) {
    return { category: 'submission', needsAction: false }
  }
  return { category: 'update', needsAction: false }
}

function cleanEntryTitle(project: Project, entry: Entry): string {
  const raw = entry.label.trim()
  if (!raw) return 'Workflow updated'
  const hasVer =
    entry.version !== undefined && !/\bv\.?\s*\d+/i.test(raw)
  if (hasVer && entry.version! >= 1) {
    return `${raw} · V${displayVersion(project, entry.version!)}`
  }
  return raw
}

export function workflowTypeLabel(p: Project): string {
  const wt = p.workflow?.workflowType
  if (wt === 'digital_proof') return 'Digital proof'
  if (wt === 'cromalin') return 'Cromalin'
  if (wt === 'cylinder_proof') return 'Cylinder proof'
  if (wt === 'artwork') return 'Master artwork'
  return p.category || 'Workflow'
}

export function deriveNotifications(
  projects: Project[],
  now: number,
  prefs: NotificationPrefs,
  readState: NotificationReadState,
  maxItems = 120,
): NotificationItem[] {
  const readSet = new Set(readState.readIds)
  const dismissedSet = new Set(readState.dismissedIds)
  const items: NotificationItem[] = []

  const uniqueProjects = [...new Map(projects.map((p) => [p.id, p])).values()]

  for (const p of uniqueProjects) {
    const active = !p.closed && !p.state
    const pending = active ? actions(p) : []
    const overdueGate = pending
      .filter((a) => a.gate.due > 0 && a.gate.due < now)
      .sort((a, b) => a.gate.due - b.gate.due)[0]

    if (overdueGate && prefs.overdueTasks) {
      const id = `overdue:${p.id}:${overdueGate.gate.due}`
      if (!dismissedSet.has(id)) {
        const at = Math.min(now, overdueGate.gate.due)
        items.push({
          id,
          projectId: p.id,
          project: p,
          category: 'overdue',
          title: `Overdue with ${overdueGate.gate.owner} · ${duration(now - overdueGate.gate.due)} late`,
          actor: overdueGate.gate.owner,
          at,
          item: overdueGate.item
            ? Math.max(0, p.items.indexOf(overdueGate.item))
            : undefined,
          version: overdueGate.item?.versions.length || undefined,
          unread: !readSet.has(id) && at > readState.lastMarkedAllReadAt,
          needsAction: true,
        })
      }
    }

    p.log.forEach((entry, idx) => {
      const at = entry.recorded || entry.at || 0
      if (!at || at > now + 5 * 60_000) return
      const { category, needsAction } = classifyEntry(entry)
      if (category === 'approval' && !prefs.approvals) return
      if (category === 'signoff' && !prefs.approvals) return
      if (category === 'rejection' && !prefs.rejections) return
      const id = `log:${p.id}:${at}:${idx}`
      if (dismissedSet.has(id)) return
      const unread = !readSet.has(id) && at > readState.lastMarkedAllReadAt
      items.push({
        id,
        projectId: p.id,
        project: p,
        category,
        title: cleanEntryTitle(p, entry),
        actor: entry.operator || 'Workspace',
        at,
        item: entry.item,
        version: entry.version,
        unread,
        needsAction,
      })
    })
  }

  items.sort((a, b) => {
    const aUrg = a.category === 'overdue' && a.unread ? 1 : 0
    const bUrg = b.category === 'overdue' && b.unread ? 1 : 0
    if (aUrg !== bUrg) return bUrg - aUrg
    return b.at - a.at
  })

  return items.slice(0, maxItems)
}

function qatarDayIndex(ms: number): number {
  return Math.floor((ms + QATAR_OFFSET) / day)
}

function bucketForTime(at: number, now: number): NotificationBucketName {
  const diff = qatarDayIndex(now) - qatarDayIndex(at)
  if (diff <= 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return 'Earlier'
}

export function groupNotifications(
  items: NotificationItem[],
  now: number,
): NotificationBucket[] {
  const order: NotificationBucketName[] = ['Today', 'Yesterday', 'Earlier']
  const buckets = new Map<
    NotificationBucketName,
    Map<string, NotificationItem[]>
  >()

  for (const name of order) buckets.set(name, new Map())

  for (const item of items) {
    const bName = bucketForTime(item.at, now)
    const map = buckets.get(bName)!
    const list = map.get(item.projectId)
    if (list) list.push(item)
    else map.set(item.projectId, [item])
  }

  const out: NotificationBucket[] = []
  for (const name of order) {
    const map = buckets.get(name)!
    if (!map.size) continue
    const stacks: NotificationStack[] = []
    for (const [projectId, group] of map.entries()) {
      group.sort((a, b) => b.at - a.at)
      const latest = group[0]
      const unreadCount = group.filter((g) => g.unread).length
      const needsActionCount = group.filter((g) => g.needsAction).length
      const topCategory =
        group.find((g) => g.category === 'overdue')?.category ||
        group.find((g) => g.category === 'rejection')?.category ||
        latest.category
      stacks.push({
        key: `${name}:${projectId}`,
        projectId,
        project: latest.project,
        items: group,
        latestAt: latest.at,
        unreadCount,
        needsActionCount,
        topCategory,
      })
    }
    stacks.sort((a, b) => b.latestAt - a.latestAt)
    out.push({ name, stacks })
  }
  return out
}

export function relativeTime(ms: number, now: number): string {
  const diff = now - ms
  if (diff < 60_000) return 'Just now'
  if (diff < hour) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < day) return `${Math.floor(diff / hour)}h ago`
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`
  return formatDate(ms, true)
}

export type KpiHealth = 'Overdue' | 'Due soon' | 'On track' | 'Approved' | 'Declined'
export type KpiSort = 'urgent' | 'newest' | 'brand'

export type GateDot = {
  owner: Owner
  status: Gate['status']
}

export type KpiRowItem = {
  project: Project
  health: KpiHealth
  statusLabel: string
  workflowLabel: string
  stageLabel: string
  pendingOwner: string
  updatedAt: number
  dueAt?: number
  dueLabel: string
  gateDots: GateDot[]
  urgencyRank: number
  searchText: string
}

export type KpiSummary = {
  total: number
  overdue: number
  dueSoon: number
  onTrack: number
  approved: number
  declined: number
}

export function buildKpiRows(projects: Project[], now: number): KpiRowItem[] {
  const seen = new Set<string>()
  const out: KpiRowItem[] = []

  for (const p of projects) {
    if (seen.has(p.id)) continue
    seen.add(p.id)

    const currentStage = stage(p)
    const pending = !p.closed && !p.state ? actions(p) : []
    const earliestDue = pending.length
      ? Math.min(...pending.map((a) => a.gate.due))
      : undefined
    const lastLogAt = p.log.at(-1)?.recorded || p.log.at(-1)?.at || 0
    const updatedAt = p.closed || p.signed || lastLogAt || workflowStart(p)

    const latestGates = p.items.flatMap((it) => it.versions.at(-1)?.gates || [])
    const gateByOwner = new Map<Owner, Gate['status']>()
    for (const g of latestGates) {
      const prev = gateByOwner.get(g.owner)
      if (
        !prev ||
        g.status === 'Rejected' ||
        (g.status === 'Pending' && prev !== 'Rejected')
      ) {
        gateByOwner.set(g.owner, g.status)
      }
    }
    const gateDots: GateDot[] = [...gateByOwner.entries()].map(
      ([owner, status]) => ({ owner, status }),
    )
    const hasRejected = gateDots.some((g) => g.status === 'Rejected')
    const pendingOwners = [...new Set(pending.map((a) => a.gate.owner))]
    const pendingOwner = pendingOwners.length
      ? pendingOwners.slice(0, 2).join(', ') +
        (pendingOwners.length > 2 ? ` +${pendingOwners.length - 2}` : '')
      : p.supplier || ''

    let health: KpiHealth
    let statusLabel: string
    let urgencyRank: number
    let dueLabel: string

    if (p.state === 'Cancelled' || p.state === 'On hold') {
      health = 'On track'
      statusLabel = p.state
      urgencyRank = 5
      dueLabel = formatDate(updatedAt, true)
    } else if (p.signed || p.closed) {
      health = 'Approved'
      statusLabel = 'Approved'
      urgencyRank = 4
      dueLabel = formatDate(p.signed || p.closed, true)
    } else if (hasRejected) {
      health = 'Declined'
      statusLabel = 'Revisions'
      urgencyRank = 1
      dueLabel = earliestDue && earliestDue < now
        ? `${duration(now - earliestDue)} late`
        : earliestDue
          ? `Due ${formatDate(earliestDue, true)}`
          : formatDate(updatedAt, true)
    } else if (earliestDue !== undefined && earliestDue < now) {
      health = 'Overdue'
      statusLabel = 'Overdue'
      urgencyRank = 0
      dueLabel = `${duration(now - earliestDue)} late`
    } else if (earliestDue !== undefined && earliestDue - now <= 24 * hour) {
      health = 'Due soon'
      statusLabel = 'Due soon'
      urgencyRank = 2
      dueLabel = `Due in ${duration(earliestDue - now)}`
    } else {
      health = 'On track'
      statusLabel = currentStage === 'Sign-off' ? 'Sign-off' : 'In review'
      urgencyRank = 3
      dueLabel = earliestDue
        ? `Due ${formatDate(earliestDue, true)}`
        : formatDate(updatedAt, true)
    }

    const searchText = [
      p.title,
      p.sku,
      p.brand,
      p.company,
      p.supplier,
      p.category,
      currentStage,
      pendingOwner,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()

    out.push({
      project: p,
      health,
      statusLabel,
      workflowLabel: workflowTypeLabel(p),
      stageLabel: currentStage,
      pendingOwner,
      updatedAt,
      dueAt: earliestDue,
      dueLabel,
      gateDots,
      urgencyRank,
      searchText,
    })
  }

  return out
}

export function summarizeKpiRows(rows: KpiRowItem[]): KpiSummary {
  const s: KpiSummary = {
    total: rows.length,
    overdue: 0,
    dueSoon: 0,
    onTrack: 0,
    approved: 0,
    declined: 0,
  }
  for (const r of rows) {
    if (r.health === 'Overdue') s.overdue++
    else if (r.health === 'Due soon') s.dueSoon++
    else if (r.health === 'Declined') s.declined++
    else if (r.health === 'Approved') s.approved++
    else s.onTrack++
  }
  return s
}

export function filterAndSortKpiRows(
  rows: KpiRowItem[],
  opts: {
    health: 'All' | KpiHealth
    query: string
    sort: KpiSort
  },
): KpiRowItem[] {
  const q = opts.query.trim().toLowerCase()
  const filtered = rows.filter((r) => {
    if (opts.health !== 'All' && r.health !== opts.health) return false
    if (q && !r.searchText.includes(q)) return false
    return true
  })

  return [...filtered].sort((a, b) => {
    if (opts.sort === 'brand') {
      return (
        (a.project.brand || 'zzz').localeCompare(b.project.brand || 'zzz') ||
        a.project.title.localeCompare(b.project.title)
      )
    }
    if (opts.sort === 'newest') {
      return b.updatedAt - a.updatedAt
    }
    // urgent
    if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank
    if (a.dueAt !== undefined && b.dueAt !== undefined && a.dueAt !== b.dueAt) {
      return a.dueAt - b.dueAt
    }
    return b.updatedAt - a.updatedAt
  })
}
