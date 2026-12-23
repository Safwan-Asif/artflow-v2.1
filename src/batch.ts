import type { DraftState } from './NewWorkflowPage'
import type { ExtractedWorkflow } from '../server/extractWorkflow'
import { isInternalDesignName, type Command, type Project } from './domain.ts'
import {
  key,
  officialCode,
  resolveMasterArtworkSource,
  resolveProofRevisionSource,
  types,
  type Directory,
  type ProductRow,
} from './libraryData.ts'
import {
  hasExistingStageHistory,
  inReviewMatch,
  sameProduct,
} from './productMatch.ts'

export type Settings = Pick<
  DraftState,
  | 'workflowType'
  | 'supplier'
  | 'intendedSupplier'
  | 'priority'
  | 'historical'
  | 'receivedAt'
  | 'deadlineAt'
  | 'reviewAt'
  | 'remarks'
  | 'selectedDepts'
  | 'approvers'
  | 'artworkSubtype'
  | 'proofSubtype'
>
export type Entry = {
  id: string
  productId?: string
  sku: string
  title: string
  brand: string
  company: string
  pack: string
  variant: string
  packaging: string
  subcategory: string
  category: string
  mode: 'existing' | 'new' | 'pending'
  files: string[]
  link: string
  design: boolean
  override: Partial<Settings>
  confirm?: string
  version?: string
  previousId?: string
}
export type Batch = {
  id: string
  rows: Entry[]
  shared: Settings
  source: string
}
export const fileKey = (f: File) => f.name + '·' + f.size
export function entry(p?: ProductRow): Entry {
  return {
    id: crypto.randomUUID(),
    productId: p?.productId,
    mode: 'existing',
    sku: p?.sku || '',
    title: p?.title || '',
    brand: p?.brand || '',
    company: p?.company || '',
    pack: p?.pack || '',
    variant: p?.variant || '',
    packaging: p?.packaging || '',
    subcategory: p?.subcategory || '',
    category: p?.category || '',
    files: [],
    link: '',
    design: false,
    override: {},
  }
}
const norm = (s: string) => key(s).replace(/[^\p{L}\p{N}]/gu, '')
function score(name: string, r: Entry) {
  const clean = norm(name)
  if (r.sku && clean.includes(norm(r.sku))) return 1000 + norm(r.sku).length
  const size = name
    .toLowerCase()
    .match(/\d+(?:[.,]\d+)?\s*(?:ml|ltr|l|kg|g)(?![a-z])/g)
  if (
    size &&
    r.pack &&
    !size.some(
      (s) =>
        key(s).replace(/\s/g, '').replace(',', '.') ===
        key(r.pack).replace(/\s/g, '').replace(',', '.'),
    )
  )
    return 0
  const title = r.title
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && clean.includes(norm(w))).length
  return (
    (r.brand && clean.includes(norm(r.brand)) ? 4 : 0) +
    (size && r.pack ? 6 : 0) +
    title * 2
  )
}
export function suggest(b: Batch, files: File[]) {
  const rows = b.rows.map((r) => ({ ...r, files: [...r.files] }))
  for (const f of files) {
    const k = fileKey(f)
    if (rows.some((r) => r.files.includes(k))) continue
    const ranks = rows
      .map((row) => ({ row, value: score(f.name, row) }))
      .sort((a, b) => b.value - a.value)
    if (ranks[0]?.value >= 6 && ranks[0].value > (ranks[1]?.value || 0))
      ranks[0].row.files.push(k)
  }
  return { ...b, rows }
}
export function startBatch(
  form: DraftState,
  dir: Directory,
  media: File[],
  products?: ExtractedWorkflow[],
  source = 'Manual',
): Batch {
  const {
    workflowType,
    supplier,
    intendedSupplier,
    priority,
    historical,
    receivedAt,
    deadlineAt,
    reviewAt,
    selectedDepts,
    approvers,
    artworkSubtype,
    proofSubtype,
  } = form
  const shared = {
    workflowType,
    supplier,
    intendedSupplier,
    priority,
    historical,
    receivedAt,
    deadlineAt,
    reviewAt,
    remarks: form.remarks || form.request,
    selectedDepts,
    approvers,
    artworkSubtype,
    proofSubtype,
  }
  const rows = (products || [form, {}]).map((item: ExtractedWorkflow, i) => {
    const exact = item.title
      ? dir.products.filter(
          (p) =>
            norm(p.title) === norm(item.title!) &&
            (!item.brand || norm(p.brand) === norm(item.brand)) &&
            (!item.packSize || norm(p.pack) === norm(item.packSize)) &&
            (!item.company || key(p.company) === key(item.company)),
        )
      : []
    const match =
      products && !item.sku && exact.length === 1
        ? exact[0]
        : dir.products.find((p) =>
            item.sku
              ? key(p.sku) === key(item.sku)
              : !products &&
                i === 0 &&
                !!form.productId &&
                p.productId === form.productId,
          )
    const r = entry(match)
    if (!match) {
      Object.assign(r, {
        mode: item.sku
          ? 'new'
          : item.title ||
              (!products && i === 0 && form.productMode === 'pending')
            ? 'pending'
            : 'existing',
        title: item.title || '',
        sku: item.sku || '',
        pack: item.packSize || '',
        brand: item.brand || '',
        company: item.company || '',
        category: item.productCategory || '',
      })
      if (!products && i === 0)
        Object.assign(r, {
          variant: form.variant || '',
          packaging: form.packaging || '',
          subcategory: form.subcategory || '',
        })
    }
    if (products && item.priority && item.priority !== priority)
      r.override.priority = item.priority
    if (products && item.stageVersion) r.version = item.stageVersion
    if (products && item.selectedDepts?.length)
      r.override.selectedDepts = item.selectedDepts
    if (item.supplier && item.supplier !== supplier)
      r.override.supplier = item.supplier
    if (item.workflowType && item.workflowType !== workflowType)
      r.override.workflowType = item.workflowType
    if (i === 0 && !products) r.link = form.attachmentLink
    return r
  })
  return suggest(
    {
      id:
        'BAT-' +
        crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase(),
      shared,
      rows,
      source,
    },
    media,
  )
}
export function inspectBatch(
  b: Batch,
  dir: Directory,
  projects: Project[],
  files: File[],
) {
  const unused = new Set(files.map(fileKey))
  const rows = b.rows.map((r, i) => {
    const s = { ...b.shared, ...r.override }
    const p = dir.products.find((p) =>
      r.productId
        ? p.productId === r.productId
        : !!r.sku && key(p.sku) === key(r.sku),
    )
    const isArtwork = s.workflowType === 'artwork'
    const isModifyArt = isArtwork && s.artworkSubtype === 'Modify'
    const isRevisionProof =
      s.workflowType === 'digital_proof' && s.proofSubtype === 'Revision'
    const effSupplier = isArtwork ? '' : s.supplier.trim()
    const history = (p?.journeys || [])
      .filter(
        (j) => isArtwork || key(effSupplier) === key(j.supplier),
      )
      .flatMap((j) => j.history)
    const stage = types.indexOf(s.workflowType)
    const version =
      r.version ||
      'v.' +
        Math.max(
          1,
          isModifyArt && p?.master ? p.master.latestVersion + 1 : 1,
          ...history.filter((h) => h.stage === stage).map((h) => h.number + 1),
          ...(p?.journeys || [])
            .filter((j) => stage === 1 || key(effSupplier) === key(j.supplier))
            .flatMap((j) => j.history)
            .filter((h) => h.approved && h.stage === stage - 1)
            .map((h) => h.number),
        )
    const masterSource = isModifyArt ? resolveMasterArtworkSource(p) : undefined
    const revProofSource = isRevisionProof
      ? resolveProofRevisionSource(p, effSupplier || undefined, r.previousId)
      : undefined
    const isNewArt = isArtwork && s.artworkSubtype !== 'Modify'
    const isNewProof =
      s.workflowType === 'digital_proof' && s.proofSubtype !== 'Revision'
    const hasStageHistory =
      !!p &&
      (isNewArt
        ? Boolean(p.master?.versions.length) ||
          hasExistingStageHistory(projects, p, '', 'artwork')
        : isNewProof && effSupplier
          ? hasExistingStageHistory(
              projects,
              p,
              effSupplier,
              'digital_proof',
            )
          : false)
    const conflict =
      p && inReviewMatch(projects, p, effSupplier, s.workflowType)
    const issue: string[] = []
    if (!isArtwork && !effSupplier)
      issue.push('Select supplier')
    if (!isArtwork && isInternalDesignName(effSupplier))
      issue.push('Choose printing supplier')
    if (r.mode === 'existing' && (!p || p.sku !== r.sku))
      issue.push('Select a Library product')
    if (isModifyArt && (!p || !masterSource))
      issue.push('Missing Master Artwork in Library')
    if (isModifyArt && !s.remarks.trim())
      issue.push('Enter modification brief')
    if (isRevisionProof && (!p || !revProofSource))
      issue.push('No Digital Proof in Library')
    if (r.mode === 'new' && (!officialCode(r.sku) || p))
      issue.push(p ? 'Code exists in Library' : 'Enter a valid code')
    if (r.mode !== 'existing' && dir.products.some((p) => sameProduct(r, p)))
      issue.push('Choose existing Library match')
    if (
      !r.title.trim() ||
      !r.brand.trim() ||
      (r.mode !== 'existing' && (!r.company.trim() || !r.pack.trim()))
    )
      issue.push('Complete product details')
    if (
      b.rows
        .slice(0, i)
        .some((o) =>
          r.sku
            ? key(r.sku) === key(o.sku)
            : r.productId
              ? r.productId === o.productId
              : sameProduct(r, o),
        )
    )
      issue.push('Duplicate SKU')
    if (isRevisionProof && !r.files.length && !r.link.trim())
      issue.push('Attach revised proof or HTTPS link')
    else if (
      !isArtwork &&
      !r.files.length &&
      !r.link &&
      s.workflowType !== 'digital_proof' &&
      s.workflowType !== 'cromalin' &&
      s.workflowType !== 'cylinder_proof'
    )
      issue.push('Assign proof or routing')
    if (!isArtwork && r.link && (!URL.canParse(r.link) || !r.link.startsWith('https://')))
      issue.push('Check proof link')
    if (!isArtwork) {
      for (const k of r.files)
        if (!unused.delete(k)) issue.push('Remap missing or repeated file')
    }
    if (conflict) issue.push('In Review workflow active')
    if (isNewArt && hasStageHistory)
      issue.push('Existing artwork — switch batch to Modify')
    if (isNewProof && effSupplier && hasStageHistory)
      issue.push('Existing proof — switch batch to Revision')
    const t = (v: string) => Date.parse(v + '+03:00')
    const received = t(s.receivedAt),
      review = s.historical && s.reviewAt ? t(s.reviewAt) : received
    if (!(
      received <= review &&
      review <= Date.now() &&
      t(s.deadlineAt) > (s.historical ? review : Date.now())
    ))
      issue.push('Check Qatar dates')
    if (
      !s.selectedDepts.length ||
      s.selectedDepts.some((d) => !s.approvers[d]?.userName.trim())
    )
      issue.push('Assign reviewers')
    if (!/^v\.[1-9]\d*$/i.test(version)) issue.push('Check version')
    return { r, s, conflict, version, issue }
  })
  const issues = rows.filter((x) => x.issue.length).length
  const unusedSet =
    b.shared.workflowType === 'artwork' ? new Set<string>() : unused
  return {
    rows,
    issues,
    unused: unusedSet,
    ready:
      !issues &&
      !unusedSet.size &&
      rows.length >= 2 &&
      rows.length <= 25 &&
      new Set(files.map(fileKey)).size === files.length,
  }
}
export async function batchCommand(
  b: Batch,
  dir: Directory,
  projects: Project[],
  files: File[],
  encode: (f: File) => Promise<{ file: string; thumb?: string }>,
  draftId?: string,
): Promise<Command> {
  const check = inspectBatch(b, dir, projects, files)
  if (!check.ready) throw Error('Resolve batch issues before launching.')
  const rows: Command[] = []
  for (const { r, s, version } of check.rows) {
    const isArtwork = s.workflowType === 'artwork'
    const isModifyArt = isArtwork && s.artworkSubtype === 'Modify'
    const isRevisionProof =
      s.workflowType === 'digital_proof' && s.proofSubtype === 'Revision'
    const prod = dir.products.find((p) =>
      r.productId
        ? p.productId === r.productId
        : !!r.sku && key(p.sku) === key(r.sku),
    )
    const sourceId = isModifyArt
      ? r.previousId || resolveMasterArtworkSource(prod)?.project.id
      : isRevisionProof
        ? r.previousId ||
          resolveProofRevisionSource(prod, s.supplier || undefined)?.project.id
        : r.previousId
    const mapped = isArtwork
      ? []
      : r.files.map((k) => files.find((f) => fileKey(f) === k)!)
    const primary = mapped[0]
    const additionalFiles = isArtwork
      ? []
      : await Promise.all(
          mapped
            .slice(1)
            .map(async (f) => ({ name: f.name, data: (await encode(f)).file })),
        )
    const cleanLink = isArtwork ? undefined : r.link.trim() || undefined
    rows.push({
      kind: 'create',
      productId: r.productId,
      owners: s.selectedDepts,
      fields: {
        title: r.title,
        sku: r.sku,
        category: 'Labels',
        productMode: r.mode,
        brand: r.brand,
        company: r.company,
        supplier: isArtwork ? '' : s.supplier,
        variant: r.variant,
        packSize: r.pack,
        packaging: r.packaging,
        subcategory: r.subcategory,
        productCategory: r.category,
        deliverables: r.packaging || 'Master artwork',
        received: s.receivedAt,
        review: s.reviewAt || s.receivedAt,
        deadline: s.deadlineAt,
        remarks: s.remarks,
        confirmActive: r.confirm || '',
        urgent: s.priority === 'Normal' ? '' : 'on',
      },
      ...(primary ? await encode(primary) : {}),
      additionalFiles,
      meta: {
        workflowType: s.workflowType,
        priority: s.priority,
        artworkSubtype: isArtwork ? s.artworkSubtype : undefined,
        proofSubtype: !isArtwork ? s.proofSubtype : undefined,
        previousId: sourceId,
        artworkChannel: 'Packaging & Labels',
        historical: s.historical,
        stageVersion: version,
        designFirst: isArtwork ? true : !primary && !cleanLink && r.design,
        subStatus:
          !isArtwork && !primary && !cleanLink
            ? 'awaiting_supplier_upload'
            : undefined,
        attachmentLink: cleanLink,
        attachmentFileName: primary?.name,
        remarks: s.remarks,
        selectedReviewDepts: s.selectedDepts,
        assignedApprovers: s.approvers,
        packSize: r.pack,
        productCategory: r.category,
      },
    })
  }
  return { kind: 'create', fields: {}, batch: { id: b.id, rows }, draftId }
}
