import {
  apply,
  displayVersion,
  isInternalDesignName,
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
    !isInternalDesignName(supplier),
    'Choose a printing supplier rather than internal Design.',
  )
  const maxVersion = Math.max(
    ...previous.items.map((i) => displayVersion(previous, i.versions.length)),
  )
  const requestedArtVer =
    c.meta?.sharedFrom?.artworkVersion ??
    (c.fields.artworkVersion ? Number(c.fields.artworkVersion) : undefined)
  const artworkVersion =
    requestedArtVer && Number.isFinite(requestedArtVer) && requestedArtVer >= 1 && requestedArtVer <= maxVersion
      ? requestedArtVer
      : maxVersion

  const existingForSupplier = (w.nextStages || []).filter(
    (s) => key(s.supplier) === key(supplier),
  )
  if (w.workflowType === 'artwork') {
    const alreadySameOrNewer = existingForSupplier.some(
      (s) => (s.artworkVersion ?? maxVersion) >= artworkVersion,
    )
    requireValid(
      !alreadySameOrNewer,
      'This supplier already has a linked proof for artwork v.' + artworkVersion + '.',
    )
  } else {
    requireValid(
      existingForSupplier.length === 0,
      'This supplier already has a linked proof.',
    )
  }
  requireValid(
    c.file || c.meta?.attachmentLink || c.meta?.subStatus === 'awaiting_supplier_upload',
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
  const primaryItem = previous.items[0]
  const startVer = Number(w.stageVersion?.match(/\d+/)?.[0]) || 1
  const localVerIdx = Math.max(
    0,
    Math.min((primaryItem?.versions.length || 1) - 1, artworkVersion - startVer),
  )
  const artworkFileId =
    primaryItem?.versions[localVerIdx]?.file || w.attachmentId
  const sharedFrom =
    w.workflowType === 'artwork'
      ? {
          artworkId: previous.id,
          artworkVersion,
          artworkFileId,
          sharedAt: 0,
        }
      : w.sharedFrom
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
        subStatus: c.meta?.subStatus,
        historical: c.meta?.historical === true,
        stageVersion:
          c.meta?.stageVersion ||
          (w.workflowType === 'artwork' ? 'v.' + artworkVersion : 'v.' + maxVersion),
        sharedFrom,
        productCategory: w.productCategory,
        packSize: w.packSize,
        artworkChannel: w.artworkChannel,
        priority: w.priority,
        proofSubtype:
          w.workflowType === 'artwork' && existingForSupplier.length > 0
            ? 'Revision'
            : 'New',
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
  child.productId = previous.productId
  child.workflow!.previousId = previous.id
  if (child.workflow?.sharedFrom && !child.workflow.sharedFrom.sharedAt) {
    child.workflow.sharedFrom.sharedAt = child.received
  }
  parent.workflow!.nextStages = [
    ...(w.nextStages || []),
    {
      id: child.id,
      supplier,
      type: next.type,
      ...(w.workflowType === 'artwork'
        ? { artworkVersion, artworkFileId, sharedAt: child.received }
        : {}),
    },
  ]
  parent.log.push({
    at: child.received,
    recorded: now,
    operator,
    label:
      next.label +
      ' started · ' +
      supplier +
      (w.workflowType === 'artwork' ? ` (Artwork v.${artworkVersion})` : ''),
  })
  child.log.push({
    at: child.received,
    recorded: now,
    operator,
    label:
      'Continued from ' +
      w.referenceCode +
      (w.workflowType === 'artwork' ? ` · Artwork v.${artworkVersion}` : ''),
  })
  return { parent, child }
}
