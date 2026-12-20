import {
  apply,
  displayVersion,
  requireValid,
  type Command,
  type Project,
} from './domain.ts'
import { key, stages, types } from './libraryData.ts'

export function nextProof(p: Project) {
  const w = p.workflow
  if (!w || !p.signed || p.state || p.category !== 'Labels' || (!p.sku && !p.productId)) return
  const index = types.indexOf(w.workflowType) + 1
  if (index < 1 || index >= types.length) return
  return { type: types[index], label: stages[index] }
}

// Each supplier proof has independent gates and files. The parent remains inspectable.
export function advance(
  previous: Project,
  c: Command,
  operator: string,
  now = Date.now(),
) {
  const next = nextProof(previous)
  requireValid(
    next &&
      previous.workflow &&
      previous.signed &&
      c.kind === 'create' &&
      c.id === previous.id,
    'Sign off the previous stage first.',
  )
  requireValid(
    c.revision === previous.log.length,
    'Project changed. Refresh before continuing.',
  )
  const w = previous.workflow
  const supplier = (
    w.workflowType === 'artwork'
      ? c.fields.supplier
      : previous.supplier || c.fields.supplier
  )?.trim()
  requireValid(supplier && supplier.length <= 200, 'Enter a supplier.')
  requireValid(
    !w.nextStages?.some((s) => key(s.supplier) === key(supplier)),
    'This supplier already has a linked proof.',
  )
  requireValid(
    c.file || c.meta?.attachmentLink,
    'Attach the new proof or provide an HTTPS link.',
  )
  const parent = previous.closed
    ? structuredClone(previous)
    : apply(
        previous,
        {
          kind: 'close',
          revision: c.revision,
          fields: { communicated: c.fields.communicated },
        },
        operator,
        now,
      )
  const version = Math.max(
    ...previous.items.map((i) => displayVersion(previous, i.versions.length)),
  )
  const child = apply(
    undefined,
    {
      kind: 'create',
      file: c.file,
      thumb: c.thumb,
      owners: c.owners,
      fields: {
        title: previous.title,
        category: previous.category,
        brand: previous.brand,
        company: previous.company,
        sku: previous.sku,
        supplier,
        packaging: w.packaging || '',
        subcategory: w.subcategory || '',
        deliverables: previous.items.map((i) => i.name).join(','),
        received: c.fields.received,
        review: c.fields.review,
        deadline: c.fields.deadline,
      },
      meta: {
        workflowType: next.type,
        historical: c.meta?.historical === true,
        stageVersion: 'v.' + version,
        productCategory: w.productCategory,
        packSize: w.packSize,
        artworkChannel: w.artworkChannel,
        priority: w.priority,
        proofSubtype: 'New',
        attachmentFileName: c.meta?.attachmentFileName,
        attachmentLink: c.meta?.attachmentLink,
      },
    },
    operator,
    now,
  )
  requireValid(
    child.received &&
      child.received >= (parent.communicated ?? previous.signed),
    'Proof receipt must follow sign-off and communication to Procurement.',
  )
  child.productId=previous.productId
  child.workflow!.previousId = previous.id
  parent.workflow!.nextStages = [
    ...(w.nextStages || []),
    { id: child.id, supplier, type: next.type },
  ]
  parent.log.push({
    at: child.received,
    recorded: now,
    operator,
    label: next.label + ' started · ' + supplier,
  })
  child.log.push({
    at: child.received,
    recorded: now,
    operator,
    label: 'Continued from ' + w.referenceCode,
  })
  return { parent, child }
}
