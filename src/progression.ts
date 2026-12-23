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
  if (
    !w ||
    !p.signed ||
    p.state ||
    p.category !== 'Labels' ||
    (!p.sku && !p.productId)
  )
    return
  const index = types.indexOf(w.workflowType) + 1
  if (index < 1 || index >= types.length) return
  return { type: types[index], label: stages[index] }
}

// Resolve shares from persisted artwork, never from a client-supplied file ID.
function artworkSource(parent: Project, version: number, sharedAt: number) {
  const w = parent.workflow
  requireValid(
    w?.workflowType === 'artwork' && parent.signed && !parent.state,
    'Select a signed master artwork.',
  )
  const proofs = parent.items[0]?.versions ?? []
  const index = version - displayVersion(parent, 1)
  const proof = proofs[index]
  requireValid(
    Number.isSafeInteger(version) &&
      version > 0 &&
      proof &&
      (index === proofs.length - 1 ||
        (proof.gates.length &&
          proof.gates.every((g) => g.status === 'Approved'))),
    'Choose an approved version of this master artwork.',
  )
  const approvedAt =
    index === proofs.length - 1
      ? parent.signed
      : Math.max(proof.at, ...proof.gates.map((g) => g.end ?? proof.at))
  requireValid(
    sharedAt >= approvedAt,
    'Proof receipt must follow artwork approval.',
  )
  return {
    artworkId: parent.id,
    artworkVersion: version,
    artworkFileId: proof.file || (index === 0 ? w.attachmentId : undefined),
    sharedAt,
  }
}

// New Workflow uses a source reference rather than the handoff command.
export function linkSource(
  child: Project,
  parent: Project,
  rawVersion?: string,
) {
  const w = child.workflow
  requireValid(
    w &&
      w.previousId === parent.id &&
      parent.workflow &&
      child.productId &&
      child.productId === parent.productId,
    'Select a source workflow for the same product.',
  )
  if (w.workflowType !== 'digital_proof') return
  if (parent.workflow.workflowType === 'digital_proof') {
    requireValid(
      key(child.supplier) === key(parent.supplier),
      'Select a proof for this supplier.',
    )
    w.sharedFrom = parent.workflow.sharedFrom
  } else {
    const version =
      rawVersion === undefined
        ? displayVersion(parent, parent.items[0]?.versions.length || 1)
        : Number(rawVersion)
    const sharedAt = child.received ?? child.registered
    const source = artworkSource(parent, version, sharedAt)
    requireValid(
      child.supplier && !isInternalDesignName(child.supplier),
      'Choose a printing supplier.',
    )
    const links = parent.workflow.nextStages ?? []
    requireValid(
      !links.some(
        (s) =>
          key(s.supplier) === key(child.supplier) &&
          (s.artworkVersion ?? version) >= version,
      ),
      'This supplier already has this artwork. Start a proof revision instead.',
    )
    w.sharedFrom = source
    parent.workflow.nextStages = [
      ...links,
      {
        id: child.id,
        supplier: child.supplier,
        type: w.workflowType,
        artworkVersion: version,
        artworkFileId: source.artworkFileId,
        sharedAt,
      },
    ]
    parent.log.push({
      at: sharedAt,
      recorded: Date.now(),
      operator: child.log.at(-1)?.operator ?? 'Marketing',
      label:
        'Digital proof started · ' +
        child.supplier +
        ' (Artwork v.' +
        version +
        ')',
    })
  }
  if (w.sharedFrom) {
    for (const item of child.items)
      for (const proof of item.versions)
        proof.artworkVersion = w.sharedFrom.artworkVersion
  }
  return parent.workflow.workflowType === 'artwork' ? parent : undefined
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
  const artworkVersion = requestedArtVer ?? maxVersion
  if (c.meta?.sharedFrom)
    requireValid(
      c.meta.sharedFrom.artworkId === previous.id,
      'Incorrect artwork source.',
    )

  const existingForSupplier = (w.nextStages || []).filter(
    (s) => key(s.supplier) === key(supplier),
  )
  if (w.workflowType === 'artwork') {
    const alreadySameOrNewer = existingForSupplier.some(
      (s) => (s.artworkVersion ?? maxVersion) >= artworkVersion,
    )
    requireValid(
      !alreadySameOrNewer,
      'This supplier already has a linked proof for artwork v.' +
        artworkVersion +
        '.',
    )
  } else {
    requireValid(
      existingForSupplier.length === 0,
      'This supplier already has a linked proof.',
    )
  }
  requireValid(
    c.file ||
      c.meta?.attachmentLink ||
      c.meta?.subStatus === 'awaiting_supplier_upload',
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
  const sharedFrom =
    w.workflowType === 'artwork'
      ? artworkSource(previous, artworkVersion, now)
      : w.sharedFrom
  const artworkFileId = sharedFrom?.artworkFileId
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
          (w.workflowType === 'artwork'
            ? 'v.' + artworkVersion
            : 'v.' + maxVersion),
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
  if (child.workflow?.sharedFrom && w.workflowType === 'artwork') {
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
