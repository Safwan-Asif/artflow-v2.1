export const categories = ['Labels', 'Branding', 'POSM', 'Misc'] as const
export const departments = [
  'Design',
  'Quality',
  'Arabic',
  'Production',
  'Marketing',
  'Supplier',
  'Procurement',
] as const
export const stages = [
  'New requests',
  'In review',
  'Rework',
  'Sign-off',
] as const
export const hour = 3600000,
  day = 24 * hour
export type Category = (typeof categories)[number]
export type Owner = (typeof departments)[number]
export type User = { name: string; role: 'Admin' | 'Marketing'; demo: boolean }
export type Gate = {
  owner: Owner
  start: number
  due: number
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled'
  end?: number
  reviewer?: string
  operator?: string
}
export type Proof = {
  sample?: 'current'
  type: string
  file?: string
  image?: boolean
  thumbnail?: boolean
  at: number
  gates: Gate[]
  correction?: Gate
}
export type Item = { name: string; versions: Proof[] }
export type Entry = {
  label: string
  at: number
  recorded: number
  operator: string
  item?: number
  version?: number
}
export type Project = {
  id: string
  title: string
  brand: string
  sku: string
  supplier: string
  company: string
  category: Category
  urgent: boolean
  received?: number
  registered: number
  deadline: number
  items: Item[]
  log: Entry[]
  closed?: number
  signed?: number
  communicated?: number
  state?: 'On hold' | 'Cancelled'
}
export type Action = { project: Project; gate: Gate; item?: Item }
export type Command = {
  kind: 'create' | 'upload' | 'decision' | 'sign' | 'close'
  id?: string
  revision?: number
  item?: number
  fields: Record<string, string>
  owners?: Owner[]
  file?: string
  thumb?: string
}
export function current(item: Item) {
  return item.versions.at(-1)
}
export function complete(item: Item) {
  return (
    !!current(item)?.gates.length &&
    current(item)!.gates.every((g) => g.status === 'Approved')
  )
}
export function stage(p: Project) {
  if (p.state) return p.state
  if (p.closed) return 'Closed'
  if (
    p.items.some((i) => current(i)?.gates.some((g) => g.status === 'Rejected'))
  )
    return 'Rework'
  if (
    p.items.some((i) => current(i)?.gates.some((g) => g.status === 'Pending'))
  )
    return 'In review'
  return p.items.every(complete) ? 'Sign-off' : 'New requests'
}
export function actions(p: Project): Action[] {
  if (p.closed || p.state) return []
  const pending: Action[] = []
  const marketing = (start: number, item?: Item) =>
    pending.push({
      project: p,
      item,
      gate: { owner: 'Marketing', status: 'Pending', start, due: p.deadline },
    })
  for (const item of p.items) {
    const v = current(item)
    if (!v) {
      marketing(p.registered, item)
      continue
    }
    for (const gate of [...v.gates, v.correction])
      if (gate?.status === 'Pending') pending.push({ project: p, item, gate })
  }
  if (stage(p) === 'Sign-off')
    marketing(
      p.signed ??
        Math.max(
          ...p.items.flatMap((i) =>
            current(i)!.gates.map((g) => g.end ?? p.registered),
          ),
        ),
    )
  return pending.sort(
    (a, b) => a.gate.due - b.gate.due || a.gate.start - b.gate.start,
  )
}
export function requireValid(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}
export function apply(
  previous: Project | undefined,
  c: Command,
  operator: string,
  now = Date.now(),
): Project {
  const f = c.fields
  const value = (key: string) =>
    typeof f[key] === 'string' ? f[key].trim().slice(0, 200) : ''
  const required = (key: string) => {
    const v = value(key)
    requireValid(v, 'Missing ' + key)
    return v
  }
  const time = (key: string, min: number, max = now) => {
    const n = Date.parse(required(key) + '+03:00')
    requireValid(
      Number.isFinite(n) && n >= min && n <= max,
      'Check ' + key + ' time in Qatar',
    )
    return n
  }
  const log = (
    p: Project,
    label: string,
    at = now,
    item?: number,
    version?: number,
  ) => p.log.push({ label, at, recorded: now, operator, item, version })
  if (c.kind === 'create') {
    const category = required('category') as Category
    requireValid(categories.includes(category), 'Invalid category')
    const items = required('deliverables')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    requireValid(
      items.length && new Set(items).size === items.length,
      'Enter distinct deliverables',
    )
    const p: Project = {
      id: crypto.randomUUID(),
      title: required('title'),
      company: value('company'),
      brand: value('brand'),
      sku: value('sku'),
      supplier: value('supplier'),
      urgent: f.urgent === 'on',
      category,
      registered: Math.floor(now / 1000) * 1000,
      received: time('received', 1),
      deadline: time('deadline', now, Infinity),
      items: items.map((name) => ({ name, versions: [] })),
      log: [],
    }
    log(p, 'Procurement request received', p.received)
    log(p, 'Project registered')
    return p
  }
  requireValid(
    previous && !previous.closed && !previous.state,
    'Project unavailable',
  )
  const p = structuredClone(previous)
  requireValid(
    c.revision === p.log.length,
    'Project changed. Refresh before continuing.',
  )
  const idx = c.item ?? 0,
    item = p.items[idx]
  requireValid(item, 'Select a deliverable')
  const v = current(item)
  if (c.kind === 'upload') {
    requireValid(
      !v || v.correction?.status === 'Pending',
      'Revision not requested',
    )
    const owners = c.owners
    requireValid(
      owners?.length &&
        new Set(owners).size === owners.length &&
        owners.every((o) => departments.includes(o)),
      'Choose review departments',
    )
    const at = time(
      'artwork',
      v?.correction?.start ?? p.received ?? p.registered,
    )
    const start = time('review', Math.max(at, p.registered))
    const due = time('due', start + 1, Infinity)
    if (v?.correction) {
      v.correction.end = at
      v.correction.status = 'Approved'
      log(p, 'Correction received', at, idx, item.versions.length)
    }
    const proof: Proof = {
      at,
      type: required('proof'),
      gates: owners.map((owner) => ({ owner, start, due, status: 'Pending' })),
    }
    if (c.file) {
      proof.file = crypto.randomUUID()
      proof.image = c.file.startsWith('data:image/')
      proof.thumbnail = !!c.thumb
    }
    item.versions.push(proof)
    log(
      p,
      (v ? 'Revision' : 'Proof') + (c.file ? ' uploaded' : ' registered'),
      now,
      idx,
      item.versions.length,
    )
    log(
      p,
      'Review requested · ' + owners.join(', '),
      start,
      idx,
      item.versions.length,
    )
  } else if (c.kind === 'decision') {
    const gate = v?.gates.find(
      (g) => g.owner === f.owner && g.status === 'Pending',
    )
    requireValid(gate && v, 'Review unavailable')
    const at = time('response', gate.start)
    requireValid(
      f.status === 'Approved' || f.status === 'Rejected',
      'Invalid decision',
    )
    gate.end = at
    gate.status = f.status
    gate.reviewer = required('reviewer')
    gate.operator = operator
    log(
      p,
      gate.owner +
        ' ' +
        f.status.toLowerCase() +
        ' · ' +
        gate.reviewer +
        (value('comment') ? ' — ' + value('comment') : ''),
      at,
      idx,
      item.versions.length,
    )
    if (f.status === 'Rejected') {
      const owner = required('correction') as Owner
      requireValid(departments.includes(owner), 'Invalid correction owner')
      const start = time('sent', at)
      requireValid(
        v.gates.every((g) => !g.end || g.end <= start),
        'Correction cannot predate another recorded decision',
      )
      for (const g of v.gates)
        if (g.status === 'Pending') {
          g.status = 'Cancelled'
          g.end = start
        }
      v.correction = {
        owner,
        start,
        due: time('due', start + 1, Infinity),
        status: 'Pending',
      }
      log(
        p,
        'Correction requested · ' + owner,
        start,
        idx,
        item.versions.length,
      )
    }
  } else if (c.kind === 'sign' && stage(p) === 'Sign-off' && !p.signed) {
    p.signed = time('signed', actions(p)[0].gate.start)
    log(p, 'Final sign-off', p.signed)
  } else if (c.kind === 'close' && p.signed && stage(p) === 'Sign-off') {
    p.communicated = time('communicated', p.signed)
    p.closed = now
    log(p, 'Approval communicated to Procurement', p.communicated)
    log(p, 'Ticket closed')
  } else throw new Error('Invalid workflow transition')
  return p
}
