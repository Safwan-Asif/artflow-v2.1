import {
  actions,
  day,
  departments,
  hour,
  stage,
  type Project,
  type Gate,
  type Entry,
} from './domain.ts'
import { date, duration } from './metrics.ts'

export function elapsed(ms: number) {
  if (ms < hour || ms >= day) return duration(Math.max(0, ms))
  const m = Math.floor(ms / 60000) % 60
  return Math.floor(ms / hour) + 'h' + (m ? ' ' + m + 'm' : '')
}
export function relative(ms: number) {
  return ms < 1000
    ? 'Now'
    : ms < 60000
      ? Math.floor(ms / 1000) + 's'
      : ms < hour
        ? Math.floor(ms / 60000) + 'm'
        : ms < day
          ? Math.floor(ms / hour) + 'h'
          : Math.floor(ms / day) + 'd'
}
export function activityRow(p: Project) {
  const pending = actions(p)
  const active = !p.closed && !p.state
  const proofs = p.items.flatMap((i) => i.versions)
  const owners = new Set([
    ...pending.map((a) => a.gate.owner),
    ...proofs.flatMap((v) =>
      [...v.gates, v.correction].flatMap((g) => (g ? [g.owner] : [])),
    ),
  ])
  return {
    p,
    pending,
    active,
    status: stage(p),
    owners,
    due: Math.min(p.deadline, ...pending.map((a) => a.gate.due)),
  }
}
export type ActivityRow = ReturnType<typeof activityRow>
export function checkpointDetails(
  p: Project,
  g: Gate,
  item: number,
  version: number,
  now: number,
) {
  const note = p.log
    .find(
      (e) =>
        e.item === item &&
        e.version === version &&
        e.at === g.end &&
        e.label.startsWith(g.owner + ' ' + g.status.toLowerCase()),
    )
    ?.label.split(' — ')
    .slice(1)
    .join(' — ')
  return [
    g.owner + ' · ' + g.status,
    version ? 'Version ' + version : '',
    g.reviewer || p.workflow?.assignedApprovers?.[g.owner]?.userName,
    g.end ? date(g.end) : 'Due ' + date(g.due),
    elapsed((g.end ?? now) - g.start),
    note,
  ]
    .filter(Boolean)
    .join('\n')
}
function eventType(label: string) {
  if (/^[^ ]+ rejected/i.test(label)) return 'Rejections'
  if (/^[^ ]+ approved|^Final sign-off|^Ticket closed/i.test(label))
    return 'Approvals'
  if (/^(Revision|Proof|Correction received)/i.test(label)) return 'Uploads'
  if (/requested/i.test(label)) return 'Requests'
  return 'Other'
}
function eventOwners(p: Project, e: Entry) {
  const [title, detail] = e.label.split(' · ')
  const proof = p.items[e.item ?? 0]?.versions[(e.version ?? 1) - 1]
  if (title === 'Review requested' && !detail)
    return proof?.gates.map((g) => g.owner) ?? []
  if (/^Revision (uploaded|registered)$/.test(title)) {
    const owner = revisionOwner(p, e)
    return owner ? [owner] : []
  }
  if (title === 'Correction received')
    return proof?.correction ? [proof.correction.owner] : []
  if (title === 'Final sign-off' || title === 'Ticket closed')
    return ['Marketing']
  if (title.startsWith('Routed to Design')) return ['Design']
  return departments.filter(
    (owner) =>
      title.startsWith(owner + ' ') ||
      (/requested|communicated/.test(title) &&
        detail?.split(', ').includes(owner)) ||
      title.endsWith('to ' + owner),
  )
}
export function streamEvents(projects: Project[]) {
  return projects
    .flatMap((p) =>
      p.log.map((e, index) => {
        const title = e.label.split(' · ')[0]
        return {
          p,
          e,
          index,
          key: JSON.stringify([p.id, index, e.recorded]),
          title,
          type: eventType(title),
          owners: eventOwners(p, e),
        }
      }),
    )
    .sort(
      (a, b) =>
        b.e.recorded - a.e.recorded ||
        b.index - a.index ||
        a.p.id.localeCompare(b.p.id),
    )
}
export type ActivityEvent = ReturnType<typeof streamEvents>[number]

// A revision belongs to the department assigned the previous proof's correction.
function revisionOwner(p: Project, e: Entry) {
  const versions = p.items[e.item ?? 0]?.versions
  if (!versions) return
  if (e.version) return versions[e.version - 2]?.correction?.owner
  return versions.find((v) => v.correction?.end === e.at)?.correction?.owner
}

export function streamLabel({ p, title, owners }: ActivityEvent) {
  const department = owners[0]
  let action = title.replace(/ rejected$/i, ' declined')
  if (/^(Revision (uploaded|registered)|Correction received)$/.test(title))
    action = department ? department + ' revised' : 'Revised'
  if (title === 'Final sign-off') action = 'Marketing approved'
  const brand = p.brand.trim()
  const category = p.workflow?.productCategory?.trim()
  const product = category
    ? [brand, category].filter(Boolean).join(' ')
    : brand && !p.title.toLowerCase().startsWith(brand.toLowerCase())
      ? brand + ' ' + p.title
      : p.title
  return action + ' – ' + product
}

// The workflow records both events in one save. Keep both in the full timeline.
export function compactStream(events: ActivityEvent[]) {
  return events.filter(({ p, e, index, title }) => {
    if (title !== 'Correction received') return true
    const next = p.log[index + 1]
    return !(
      next?.recorded === e.recorded &&
      next.item === e.item &&
      /^Revision (uploaded|registered)/.test(next.label)
    )
  })
}
