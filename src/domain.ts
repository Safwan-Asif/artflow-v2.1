export const mediaTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/webm',
]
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
export type Role = 'Admin' | 'Marketing' | 'Guest'
export type Owner = (typeof departments)[number]
export type User = { name: string; role: Role; demo: boolean }
export type Gate = {
  owner: Owner
  start: number
  due: number
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled'
  end?: number
  evidence?: { id: string; name: string }
  comment?: string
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
export type WorkflowType =
  'artwork' | 'digital_proof' | 'cromalin' | 'cylinder_proof'
export type PriorityLevel = 'Normal' | 'High' | 'Urgent'
export type ApproverInfo = {
  userId?: string
  userName: string
  email?: string
}
export type WorkflowMeta = {
  batchId?: string
  batchFingerprint?: string
  historical?: boolean
  designFirst?: boolean
  previousId?: string
  nextStages?: { id: string; supplier: string; type: WorkflowType }[]
  workflowType: WorkflowType
  artworkSubtype?: 'New' | 'Modify'
  proofSubtype?: 'New' | 'Revision'
  priority: PriorityLevel
  packSize?: string
  stageVersion: string
  subcategory?: string
  packaging?: string
  productCategory?: string
  artworkChannel: string
  subStatus: 'awaiting_design_upload' | 'in_parallel_review'
  referenceCode: string
  selectedReviewDepts: Owner[]
  assignedApprovers?: Partial<Record<Owner, ApproverInfo>>
  additionalAttachments?: { id: string; name: string }[]
  attachmentId?: string
  attachmentFileName?: string
  attachmentLink?: string
  remarks?: string
  initiator?: string
}
export type Project = {
  productId?: string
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
  workflow?: WorkflowMeta
}
export type Action = { project: Project; gate: Gate; item?: Item }
export type Command = {
  batch?: {id:string; rows:Command[]}
  productId?: string
  draftId?: string
  kind: 'create' | 'upload' | 'decision' | 'sign' | 'close' | 'cancel'
  id?: string
  revision?: number
  item?: number
  fields: Record<string, string>
  owners?: Owner[]
  file?: string
  thumb?: string
  additionalFiles?: { name: string; data: string }[]
  meta?: Partial<WorkflowMeta>
}
export function workflowStart(p: Project) {
  return p.workflow?.historical ? (p.received ?? p.registered) : p.registered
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
      if (p.workflow?.workflowType === 'artwork') {
        pending.push({
          project: p,
          item,
          gate: {
            owner: 'Design',
            status: 'Pending',
            start: workflowStart(p),
            due: p.deadline,
            reviewer:
              p.workflow.assignedApprovers?.Design?.userName || 'Nazir Abbas',
          },
        })
      } else {
        marketing(workflowStart(p), item)
      }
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
    const rawDeliverables =
      value('deliverables') || value('packSize') || 'Master artwork'
    const items = rawDeliverables
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    requireValid(
      items.length && new Set(items).size === items.length,
      'Enter distinct deliverables',
    )
    const meta = c.meta
    if (meta?.attachmentLink) {
      requireValid(
        URL.canParse(meta.attachmentLink) &&
          new URL(meta.attachmentLink).protocol === 'https:',
        'Enter an HTTPS attachment link',
      )
    }
    const priority: PriorityLevel =
      meta?.priority === 'Urgent' || meta?.priority === 'High'
        ? meta.priority
        : 'Normal'
    const slaHours = priority === 'Urgent' ? 12 : priority === 'High' ? 24 : 48
    const received = value('received') ? time('received', 1) : now
    const historical = meta?.historical === true
    const deadline = value('deadline')
      ? time('deadline', historical ? received + 1 : now + 1, Infinity)
      : now + slaHours * hour
    const id = crypto.randomUUID()
    const year = new Date(now + 3 * hour).getUTCFullYear()
    const refSeq = String((parseInt(id.slice(0, 4), 16) % 900) + 100)
    const referenceCode = meta?.referenceCode || `WF-${year}-${refSeq}`
    const wfType = meta?.workflowType
    const depts = (
      meta?.selectedReviewDepts?.length
        ? meta.selectedReviewDepts
        : (c.owners ?? [])
    ).filter((o) => departments.includes(o))
    const isParallelProof =
      !!wfType &&
      (wfType !== 'artwork' ||
        (meta?.designFirst !== true && (!!c.file || !!meta?.attachmentLink)))
    const reviewAt =
      historical && isParallelProof && value('review')
        ? time('review', received)
        : historical
          ? received
          : now
    if (isParallelProof) {
      requireValid(
        deadline > reviewAt,
        'Deadline must follow the review request.',
      )
      requireValid(
        new Set(depts).size === depts.length,
        'Duplicate review department.',
      )
      requireValid(depts.length > 0, 'Select at least one review department')
    }
    const proofLabelMap: Record<WorkflowType, string> = {
      artwork: 'Artwork',
      digital_proof: 'Digital Proof',
      cromalin: 'Cromalin Proof',
      cylinder_proof: 'Cylinder Proof',
    }
    if (c.additionalFiles !== undefined) {
      requireValid(
        Array.isArray(c.additionalFiles) &&
          c.additionalFiles.length <= 9 &&
          (!c.additionalFiles.length || (wfType && c.file)) &&
          c.additionalFiles.every(
            (f) =>
              typeof f.name === 'string' &&
              f.name.trim() &&
              typeof f.data === 'string',
          ),
        'Invalid workflow attachments',
      )
    }
    const sharedFileId = wfType && c.file ? crypto.randomUUID() : undefined
    const p: Project = {
      id,
      title: required('title'),
      company: value('company'),
      brand: value('brand'),
      sku: value('sku'),
      supplier: value('supplier'),
      urgent: f.urgent === 'on' || priority === 'Urgent' || priority === 'High',
      category,
      registered: Math.floor(now / 1000) * 1000,
      received,
      deadline,
      items: items.map((name) => ({
        name,
        versions: isParallelProof
          ? [
              {
                at: received,
                type:
                  proofLabelMap[wfType] +
                  (meta?.proofSubtype ? ` (${meta.proofSubtype})` : ''),
                ...(sharedFileId
                  ? {
                      file: sharedFileId,
                      image: c.file?.startsWith('data:image/'),
                      thumbnail: !!c.thumb,
                    }
                  : {}),
                gates: depts.map((owner) => ({
                  owner,
                  start: reviewAt,
                  due: deadline,
                  status: 'Pending' as const,
                  reviewer: meta?.assignedApprovers?.[owner]?.userName,
                })),
              },
            ]
          : [],
      })),
      log: [],
      ...(wfType
        ? {
            workflow: {
              historical,
              workflowType: wfType,
              artworkSubtype: meta?.artworkSubtype,
              proofSubtype: meta?.proofSubtype,
              priority,
              packSize: meta?.packSize || value('packSize') || undefined,
              subcategory: value('subcategory'),
              packaging: value('packaging'),
              stageVersion: meta?.stageVersion || 'v.1',
              productCategory:
                meta?.productCategory || value('productCategory') || undefined,
              artworkChannel: meta?.artworkChannel || category,
              subStatus: isParallelProof
                ? 'in_parallel_review'
                : 'awaiting_design_upload',
              referenceCode,
              selectedReviewDepts: depts,
              assignedApprovers: meta?.assignedApprovers,
              additionalAttachments: c.additionalFiles?.map((f) => ({
                id: crypto.randomUUID(),
                name: f.name,
              })),
              attachmentId: sharedFileId,
              attachmentFileName: meta?.attachmentFileName,
              attachmentLink: meta?.attachmentLink,
              remarks: meta?.remarks || value('remarks') || undefined,
              initiator: operator,
            },
          }
        : {}),
    }
    log(p, 'Procurement request received', p.received)
    log(
      p,
      wfType ? `Project registered · ${referenceCode}` : 'Project registered',
    )
    if (p.sku) log(p, `SKU registered · ${p.sku}`)
    if (wfType === 'artwork' && !isParallelProof) {
      const designer =
        meta?.assignedApprovers?.Design?.userName || 'Nazir Abbas'
      log(p, `Routed to Design Studio · ${designer}`)
    } else if (isParallelProof) {
      log(p, `Review requested · ${depts.join(', ')}`, reviewAt, 0, 1)
    }
    if (p.workflow?.remarks) {
      log(p, `Briefing · ${p.workflow.remarks}`)
    }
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
    // Historical requests can precede registration. The log retains the entry time.
    const start = time('review', 1, Infinity)
    requireValid(
      start >= at,
      'Review requested cannot be before artwork received.',
    )
    requireValid(
      start <= now,
      'Review requested cannot be in the future (Qatar time).',
    )
    const due = time('due', 1, Infinity)
    requireValid(
      due > start,
      'Review deadline must be after the review request.',
    )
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
    if (!v && !c.file && f.reuse === 'on') {
      requireValid(p.workflow?.attachmentId, 'No captured file available.')
      proof.file = p.workflow.attachmentId
      proof.image = /\.(jpe?g|png|webp)$/i.test(
        p.workflow.attachmentFileName || '',
      )
    }
    item.versions.push(proof)
    if (p.workflow) p.workflow.subStatus = 'in_parallel_review'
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
    gate.comment = value('comment')
    if (c.file)
      gate.evidence = {
        id: crypto.randomUUID(),
        name: value('evidenceName') || 'Decision attachment',
      }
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
      requireValid(gate.comment, 'Enter a reason for declining this proof.')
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
    p.closed = p.workflow?.historical ? p.communicated : now
    log(p, 'Approval communicated to Procurement', p.communicated)
    log(p, 'Ticket closed', p.closed)
  } else if (c.kind === 'cancel') {
    const reason = value('reason')
    p.state = 'Cancelled'
    for (const item of p.items) {
      for (const ver of item.versions) {
        for (const g of ver.gates) {
          if (g.status === 'Pending') {
            g.status = 'Cancelled'
            g.end = now
          }
        }
        if (ver.correction?.status === 'Pending') {
          ver.correction.status = 'Cancelled'
          ver.correction.end = now
        }
      }
    }
    log(
      p,
      reason ? `Workflow cancelled · ${reason}` : 'Workflow cancelled',
      now,
    )
  } else throw new Error('Invalid workflow transition')
  return p
}

export function canDeleteProject(
  p: Project,
  allProjects: Project[] = [],
): { ok: boolean; reason?: string } {
  if (p.signed || p.communicated || p.closed) {
    return {
      ok: false,
      reason:
        'Signed or closed workflows cannot be deleted. Keep the record for audit history.',
    }
  }
  if (
    p.workflow?.previousId ||
    (p.workflow?.nextStages?.length ?? 0) > 0 ||
    allProjects.some(
      (other) =>
        other.id !== p.id &&
        (other.workflow?.previousId === p.id ||
          other.workflow?.nextStages?.some((n) => n.id === p.id)),
    )
  ) {
    return {
      ok: false,
      reason:
        'Linked production stage workflows cannot be deleted. Cancel the workflow instead.',
    }
  }
  if (p.items.some((item) => item.versions.length > 1)) {
    return {
      ok: false,
      reason:
        'Workflows with submitted revisions cannot be deleted. Cancel the workflow instead.',
    }
  }
  if (
    p.items.some((item) =>
      item.versions.some(
        (v) =>
          v.gates.some(
            (g) => g.status === 'Approved' || g.status === 'Rejected',
          ) ||
          (v.correction &&
            (v.correction.status === 'Approved' ||
              v.correction.status === 'Rejected')),
      ),
    )
  ) {
    return {
      ok: false,
      reason:
        'Workflows with recorded department decisions cannot be deleted. Cancel the workflow instead.',
    }
  }
  return { ok: true }
}

export function projectFileIds(p: Project): string[] {
  const ids = new Set<string>()
  const add = (id?: string) => {
    if (!id) return
    ids.add(id)
    ids.add(id + '-thumb')
  }
  add(p.workflow?.attachmentId)
  for (const extra of p.workflow?.additionalAttachments ?? []) {
    add(extra.id)
  }
  for (const item of p.items) {
    for (const v of item.versions) {
      add(v.file)
      for (const g of v.gates) add(g.evidence?.id)
      add(v.correction?.evidence?.id)
    }
  }
  return [...ids]
}

// A workflow can start at an existing Library stage number. File indexes stay local.
export function displayVersion(p: Project, local: number) {
  const start = Number(p.workflow?.stageVersion.match(/\d+/)?.[0]) || 1
  return start + Math.max(0, local - 1)
}
