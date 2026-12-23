import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, day, mediaTypes, type Project } from '../src/domain.ts'
import {
  catalog,
  formatVersionCode,
  getDigitalProofRevisionOptions,
  getPreviousVersionPreviews,
  hasMasterArtworkFile,
  hasProofRevisionFile,
  resolveMasterArtworkSource,
  resolveProjectPreviousVersions,
  resolveProofRevisionSource,
  sampleLibrary,
  type Product,
} from '../src/libraryData.ts'
import {
  batchCommand,
  entry,
  inspectBatch,
  type Batch,
  type Settings,
} from '../src/batch.ts'
import { dateInput } from '../src/metrics.ts'

const now = Date.parse('2026-12-24T12:00:00Z')
const dt = (offsetDays: number) => dateInput(now - offsetDays * day)
const samplePdf = 'data:application/pdf;base64,JVBERg=='
const samplePng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function makeProduct(sku: string, title: string, supplier = ''): Product {
  return {
    kind: 'product',
    productId: `pid:${sku}`,
    company: 'QFI',
    sku,
    brand: 'Zain',
    title,
    category: 'Labels',
    subcategory: 'Corn Oil',
    pack: '5L',
    packaging: 'Jerry Can',
    supplier,
  }
}

function signOffArtwork(p: Project, d: number): Project {
  const reviewed = apply(
    p,
    {
      kind: 'decision',
      revision: p.log.length,
      fields: {
        owner: 'Design',
        status: 'Approved',
        reviewer: 'Nazir Abbas',
        response: dt(d),
      },
    },
    'Marketing',
    now,
  )
  const signed = apply(
    reviewed,
    {
      kind: 'sign',
      revision: reviewed.log.length,
      fields: { signed: dt(d) },
    },
    'Marketing',
    now,
  )
  return apply(
    signed,
    {
      kind: 'close',
      revision: signed.log.length,
      fields: { communicated: dt(d) },
    },
    'Marketing',
    now,
  )
}

function baseSettings(patch: Partial<Settings> = {}): Settings {
  return {
    workflowType: 'artwork',
    supplier: '',
    intendedSupplier: '',
    priority: 'Normal',
    historical: true,
    receivedAt: dt(2),
    deadlineAt: dateInput(now + 2 * day),
    reviewAt: dt(2),
    remarks: '',
    selectedDepts: ['Design'],
    approvers: {
      Design: { userName: 'Nazir Abbas' },
      Quality: { userName: 'Quality' },
      Arabic: { userName: 'Shadi' },
      Production: { userName: 'Production' },
      Marketing: { userName: 'Marketing' },
      Supplier: { userName: 'Supplier' },
      Procurement: { userName: 'Procurement' },
    },
    artworkSubtype: 'New',
    proofSubtype: 'New',
    ...patch,
  }
}

test('resolveMasterArtworkSource blocks brief-only empty artworks and resolves latest Master Artwork', () => {
  const briefOnlyArt = apply(
    undefined,
    {
      kind: 'create',
      productId: 'pid:SKU-EMPTY',
      owners: ['Design'],
      fields: {
        title: 'Zain Corn 5L',
        sku: 'SKU-EMPTY',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        packaging: 'Jerry Can',
        supplier: '',
        received: dt(4),
        review: dt(4),
        deadline: dateInput(now + 2 * day),
        remarks: 'Initial creative brief',
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'New',
        designFirst: true,
        historical: true,
      },
    },
    'Marketing',
    now,
  )
  assert.equal(briefOnlyArt.supplier, '')
  assert.equal(briefOnlyArt.workflow?.subStatus, 'awaiting_design_upload')
  assert.equal(briefOnlyArt.workflow?.remarks, 'Initial creative brief')

  const launchedMaster = apply(
    undefined,
    {
      kind: 'create',
      productId: 'pid:SKU-MASTER',
      owners: ['Design'],
      file: samplePdf,
      fields: {
        title: 'Zain Sunflower 3L',
        sku: 'SKU-MASTER',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        packaging: 'Bottle',
        supplier: '',
        received: dt(10),
        review: dt(10),
        deadline: dt(5),
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'New',
        historical: true,
      },
    },
    'Marketing',
    now,
  )
  const signedMasterV1 = signOffArtwork(launchedMaster, 9)
  const revisedV2 = signOffArtwork(
    apply(
      signedMasterV1,
      {
        kind: 'revise',
        id: signedMasterV1.id,
        revision: signedMasterV1.log.length,
        owners: ['Design'],
        file: samplePng,
        fields: {
          received: dt(6),
          review: dt(6),
          deadline: dt(2),
          notes: 'Updated barcode placement',
        },
        meta: { historical: true },
      },
      'Marketing',
      now,
    ),
    5,
  )

  const dir = catalog(
    [
      makeProduct('SKU-NOART', 'SKU Without Artwork'),
      makeProduct('SKU-EMPTY', 'Zain Corn 5L'),
      makeProduct('SKU-MASTER', 'Zain Sunflower 3L'),
    ],
    [briefOnlyArt, revisedV2],
  )

  const noArtRow = dir.products.find((r) => r.sku === 'SKU-NOART')
  const emptyRow = dir.products.find((r) => r.sku === 'SKU-EMPTY')
  const masterRow = dir.products.find((r) => r.sku === 'SKU-MASTER')

  assert.equal(hasMasterArtworkFile(noArtRow), false)
  assert.equal(hasMasterArtworkFile(emptyRow), false)
  assert.equal(hasMasterArtworkFile(masterRow), true)

  const match = resolveMasterArtworkSource(masterRow)
  assert.ok(match)
  assert.equal(match.kind, 'artwork')
  assert.equal(match.versionNumber, 2)
  assert.equal(match.project.id, revisedV2.id)
  assert.equal(match.fileId, revisedV2.items[0].versions[1].file)
})

test('resolveProofRevisionSource strictly requires Digital Proof and groups versions by supplier', () => {
  const masterOnly = apply(
    undefined,
    {
      kind: 'create',
      productId: 'pid:SKU-FALLBACK',
      owners: ['Design'],
      file: samplePdf,
      fields: {
        title: 'Master Only Pack',
        sku: 'SKU-FALLBACK',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        packaging: 'Bottle',
        supplier: '',
        received: dt(8),
        review: dt(8),
        deadline: dt(4),
      },
      meta: { workflowType: 'artwork', artworkSubtype: 'New', historical: true },
    },
    'Marketing',
    now,
  )

  const dpEyg = apply(
    undefined,
    {
      kind: 'create',
      productId: 'pid:SKU-DP',
      owners: ['Quality'],
      file: samplePng,
      fields: {
        title: 'Digital Proof Pack',
        sku: 'SKU-DP',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        packaging: 'Carton',
        supplier: 'EYG Printing',
        received: dt(6),
        review: dt(6),
        deadline: dt(3),
      },
      meta: {
        workflowType: 'digital_proof',
        proofSubtype: 'New',
        historical: true,
      },
    },
    'Marketing',
    now,
  )

  const dpPanda = apply(
    undefined,
    {
      kind: 'create',
      productId: 'pid:SKU-DP',
      owners: ['Quality'],
      file: samplePdf,
      fields: {
        title: 'Digital Proof Pack',
        sku: 'SKU-DP',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        packaging: 'Carton',
        supplier: 'Panda Printing',
        received: dt(4),
        review: dt(4),
        deadline: dt(1),
      },
      meta: {
        workflowType: 'digital_proof',
        proofSubtype: 'New',
        historical: true,
      },
    },
    'Marketing',
    now,
  )

  const dir = catalog(
    [
      makeProduct('SKU-NONE', 'No Files Yet'),
      makeProduct('SKU-FALLBACK', 'Master Only Pack', 'Panda Printing'),
      makeProduct('SKU-DP', 'Digital Proof Pack', 'Panda Printing'),
    ],
    [masterOnly, dpEyg, dpPanda],
  )

  assert.equal(
    hasProofRevisionFile(dir.products.find((r) => r.sku === 'SKU-NONE')),
    false,
  )
  // Strict: Master-Artwork-only SKU must NOT appear in Revision Digital Proof
  assert.equal(
    hasProofRevisionFile(dir.products.find((r) => r.sku === 'SKU-FALLBACK')),
    false,
  )
  assert.equal(
    resolveProofRevisionSource(dir.products.find((r) => r.sku === 'SKU-FALLBACK')),
    undefined,
  )

  const dpRow = dir.products.find((r) => r.sku === 'SKU-DP')
  const options = getDigitalProofRevisionOptions(dpRow)
  assert.deepEqual(
    options.map((o) => o.supplier),
    ['EYG Printing', 'Panda Printing'],
  )
  assert.equal(options[0].versions.length, 1)
  assert.equal(options[0].versions[0].project.id, dpEyg.id)
  assert.equal(options[1].versions.length, 1)
  assert.equal(options[1].versions[0].project.id, dpPanda.id)

  const eygOnly = resolveProofRevisionSource(dpRow, 'EYG Printing')
  assert.ok(eygOnly)
  assert.equal(eygOnly.kind, 'digital_proof')
  assert.equal(eygOnly.project.id, dpEyg.id)
  assert.equal(eygOnly.supplier, 'EYG Printing')

  const pandaOnly = resolveProofRevisionSource(dpRow, 'Panda Printing')
  assert.ok(pandaOnly)
  assert.equal(pandaOnly.project.id, dpPanda.id)
  assert.equal(pandaOnly.supplier, 'Panda Printing')

  // Verify getPreviousVersionPreviews for Modify Artwork, Revision DP, and New DP
  const modPreviews = getPreviousVersionPreviews(
    dir.products.find((r) => r.sku === 'SKU-FALLBACK'),
    'modify_artwork',
  )
  assert.equal(modPreviews.length, 1)
  assert.equal(modPreviews[0].kind, 'artwork')

  const revPreviews = getPreviousVersionPreviews(dpRow, 'revision_proof', 'EYG Printing')
  assert.equal(revPreviews.length, 1)
  assert.equal(revPreviews[0].supplier, 'EYG Printing')

  // Include a Master Artwork on SKU-DP to verify New Digital Proof returns ONLY the single latest Approved Master Artwork
  const dpMaster = apply(
    undefined,
    {
      kind: 'create',
      productId: 'pid:SKU-DP',
      owners: ['Design'],
      file: samplePdf,
      fields: {
        title: 'Digital Proof Pack',
        sku: 'SKU-DP',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        packaging: 'Carton',
        supplier: '',
        received: dt(10),
        review: dt(10),
        deadline: dt(7),
      },
      meta: { workflowType: 'artwork', artworkSubtype: 'New', historical: true },
    },
    'Marketing',
    now,
  )
  const dirFull = catalog([makeProduct('SKU-DP', 'Digital Proof Pack', 'Panda Printing')], [dpMaster, dpEyg, dpPanda])
  const fullDpRow = dirFull.products.find((r) => r.sku === 'SKU-DP')
  const newDpPreviews = getPreviousVersionPreviews(fullDpRow, 'new_proof', 'Panda Printing')
  assert.equal(newDpPreviews.length, 1)
  assert.equal(newDpPreviews[0].kind, 'artwork')
  assert.equal(newDpPreviews[0].project.id, dpMaster.id)

  // Revision DP includes same-supplier DP + single latest Master Artwork (never other suppliers)
  const revFullPreviews = getPreviousVersionPreviews(fullDpRow, 'revision_proof', 'Panda Printing')
  assert.equal(revFullPreviews.length, 2)
  assert.equal(revFullPreviews[0].kind, 'digital_proof')
  assert.equal(revFullPreviews[0].supplier, 'Panda Printing')
  assert.equal(revFullPreviews[1].kind, 'artwork')
  assert.equal(revFullPreviews[1].project.id, dpMaster.id)
})

test('smart version rules: single canonical Master chain, Approved-first DP, Declined-latest Modify Artwork, and Revision Approved+Declined pair', () => {
  const now = Date.parse('2026-12-20T09:00:00Z')
  assert.equal(formatVersionCode(1), 'V.01')
  assert.equal(formatVersionCode(12), 'V.12')

  // 1. Supplemental sampleLibrary emits at most ONE Master Artwork per SKU with empty supplier
  const sample = sampleLibrary(now)
  const masterCounts = new Map<string, number>()
  for (const proj of sample.projects) {
    if (proj.items[0]?.versions.at(-1)?.type === 'Artwork') {
      assert.equal(proj.supplier, '', `Master Artwork ${proj.id} must have no supplier`)
      masterCounts.set(proj.sku, (masterCounts.get(proj.sku) || 0) + 1)
    }
  }
  for (const [sku, count] of masterCounts.entries()) {
    assert.equal(count, 1, `SKU ${sku} should have exactly 1 Master Artwork project`)
  }

  // 2. Build SKU with Approved Master V.01 + newer Declined Master V.02
  const makeMaster = (id: string, daysAgo: number, status: 'Approved' | 'Rejected'): Project => ({
    id,
    productId: 'pid:SKU-SMART',
    category: 'Labels',
    company: 'QFI',
    brand: 'Zain',
    title: 'Smart Oil 5L',
    sku: 'SKU-SMART',
    supplier: '',
    registered: now - daysAgo * day,
    deadline: now - (daysAgo - 2) * day,
    urgent: false,
    signed: status === 'Approved' ? now - daysAgo * day : undefined,
    closed: status === 'Approved' ? now - daysAgo * day : undefined,
    workflow: {
      workflowType: 'artwork',
      artworkSubtype: id === 'm1' ? 'New' : 'Modify',
      artworkChannel: 'Packaging & Labels',
      stageVersion: id === 'm1' ? 'v.1' : 'v.2',
      priority: 'Normal',
      subStatus: 'in_parallel_review',
      referenceCode: 'WF-' + id.toUpperCase(),
      selectedReviewDepts: ['Quality'],
    },
    items: [
      {
        name: 'Jerry Can',
        versions: [
          {
            sample: 'current',
            type: 'Artwork',
            at: now - daysAgo * day,
            gates: [{ owner: 'Quality', start: now - daysAgo * day, due: now, status, end: now - daysAgo * day }],
          },
        ],
      },
    ],
    log: [],
  })

  // 3. Build SKU with Panda DP V.01 Approved + V.02 Declined + EYG DP V.01 Approved
  const makeDp = (
    id: string,
    supplier: string,
    ver: string,
    daysAgo: number,
    status: 'Approved' | 'Rejected',
  ): Project => ({
    id,
    productId: 'pid:SKU-SMART',
    category: 'Labels',
    company: 'QFI',
    brand: 'Zain',
    title: 'Smart Oil 5L',
    sku: 'SKU-SMART',
    supplier,
    registered: now - daysAgo * day,
    deadline: now - (daysAgo - 2) * day,
    urgent: false,
    signed: status === 'Approved' ? now - daysAgo * day : undefined,
    closed: status === 'Approved' ? now - daysAgo * day : undefined,
    workflow: {
      workflowType: 'digital_proof',
      proofSubtype: 'New',
      artworkChannel: 'Packaging & Labels',
      stageVersion: ver,
      priority: 'Normal',
      subStatus: 'in_parallel_review',
      referenceCode: 'WF-' + id.toUpperCase(),
      selectedReviewDepts: ['Quality'],
    },
    items: [
      {
        name: 'Jerry Can',
        versions: [
          {
            sample: 'current',
            type: 'Digital Proof',
            at: now - daysAgo * day,
            gates: [{ owner: 'Quality', start: now - daysAgo * day, due: now, status, end: now - daysAgo * day }],
          },
        ],
      },
    ],
    log: [],
  })

  const m1 = makeMaster('m1', 10, 'Approved')
  const m2 = makeMaster('m2', 5, 'Rejected')
  const dpPanda1 = makeDp('dp-p1', 'Panda Printing', 'v.1', 4, 'Approved')
  const dpPanda2 = makeDp('dp-p2', 'Panda Printing', 'v.2', 2, 'Rejected')
  const dpEyg1 = makeDp('dp-e1', 'EYG Printing', 'v.1', 1, 'Approved')
  const all = [m1, m2, dpPanda1, dpPanda2, dpEyg1]
  const smartDir = catalog([makeProduct('SKU-SMART', 'Smart Oil 5L', '')], all)
  const row = smartDir.products.find((r) => r.sku === 'SKU-SMART')

  // Modify Artwork -> single latest Master Artwork EVEN IF Declined (m2)
  const modLauncher = getPreviousVersionPreviews(row, 'modify_artwork')
  assert.equal(modLauncher.length, 1)
  assert.equal(modLauncher[0].project.id, 'm2')
  assert.equal(modLauncher[0].status, 'Declined')

  const launchedMod: Project = { ...m2, id: 'mod-new', workflow: { ...m2.workflow!, artworkSubtype: 'Modify', stageVersion: 'v.3', previousId: 'm2' }, items: [{ name: 'Jerry Can', versions: [] }] }
  const modPD = resolveProjectPreviousVersions(launchedMod, [...all, launchedMod])
  assert.equal(modPD.length, 1)
  assert.equal(modPD[0].project.id, 'm2')

  // New Digital Proof -> single latest Approved Master Artwork (m1, NOT declined m2, NO DPs)
  const newDpLauncher = getPreviousVersionPreviews(row, 'new_proof', 'Panda Printing')
  assert.equal(newDpLauncher.length, 1)
  assert.equal(newDpLauncher[0].project.id, 'm1')
  assert.equal(newDpLauncher[0].status, 'Approved')

  const launchedNewDp: Project = { ...dpPanda1, id: 'dp-new', workflow: { ...dpPanda1.workflow!, proofSubtype: 'New', stageVersion: 'v.1' }, items: [{ name: 'Jerry Can', versions: [] }] }
  const newDpPD = resolveProjectPreviousVersions(launchedNewDp, [...all, launchedNewDp])
  assert.equal(newDpPD.length, 1)
  assert.equal(newDpPD[0].project.id, 'm1')

  // Revision Digital Proof (Panda) -> latest Approved (dp-p1) + newer Declined (dp-p2) + latest Master (m2), NO EYG!
  const revLauncher = getPreviousVersionPreviews(row, 'revision_proof', 'Panda Printing')
  assert.deepEqual(
    revLauncher.map((v) => v.project.id),
    ['dp-p1', 'dp-p2', 'm2'],
  )
  assert.equal(revLauncher[0].status, 'Approved')
  assert.equal(revLauncher[1].status, 'Declined')
  assert.equal(revLauncher[2].kind, 'artwork')

  const launchedRevDp: Project = { ...dpPanda1, id: 'dp-rev', supplier: 'Panda Printing', workflow: { ...dpPanda1.workflow!, proofSubtype: 'Revision', stageVersion: 'v.3', previousId: 'dp-p1' }, items: [{ name: 'Jerry Can', versions: [] }] }
  const revPD = resolveProjectPreviousVersions(launchedRevDp, [...all, launchedRevDp])
  assert.deepEqual(
    revPD.map((v) => v.project.id),
    ['dp-p1', 'dp-p2', 'm2'],
  )
})

test('mediaTypes allows only PNG, JPG, PDF; Artwork upload persists optional HTTPS link; Activity logs order correctly', () => {
  assert.deepEqual([...mediaTypes].sort(), [
    'application/pdf',
    'image/jpeg',
    'image/png',
  ])

  const art = apply(
    undefined,
    {
      kind: 'create',
      owners: ['Design'],
      fields: {
        title: 'Internal New Artwork',
        sku: 'SKU-ART-LINK',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        supplier: '',
        received: dt(3),
        review: dt(3),
        deadline: dateInput(now + 2 * day),
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'New',
        designFirst: true,
        historical: true,
      },
    },
    'Marketing',
    now,
  )
  assert.equal(art.log[0].label, 'Marketing initiated')
  assert.ok(!art.log.some((l) => /Procurement request received/i.test(l.label)))

  // Design upload with file + optional HTTPS link succeeds and persists link
  const uploaded = apply(
    art,
    {
      kind: 'upload',
      revision: art.log.length,
      item: 0,
      owners: ['Quality'],
      file: samplePng,
      fields: {
        artwork: dt(2),
        review: dt(2),
        due: dateInput(now + 2 * day),
      },
      meta: {
        attachmentLink: 'https://drive.google.com/file/d/abc123/view',
      },
    },
    'Marketing',
    now,
  )
  assert.equal(
    uploaded.workflow?.attachmentLink,
    'https://drive.google.com/file/d/abc123/view',
  )

  // Non-HTTPS link is rejected on upload
  assert.throws(
    () =>
      apply(
        art,
        {
          kind: 'upload',
          revision: art.log.length,
          item: 0,
          owners: ['Quality'],
          file: samplePng,
          fields: {
            artwork: dt(2),
            review: dt(2),
            due: dateInput(now + 2 * day),
          },
          meta: { attachmentLink: 'http://insecure.example/file.pdf' },
        },
        'Marketing',
        now,
      ),
    /Enter a valid HTTPS link/i,
  )

  // Digital Proof logs exact intake steps at p.received, ordered newest-top via tie-breaker
  const dp = apply(
    undefined,
    {
      kind: 'create',
      owners: ['Quality', 'Arabic'],
      file: samplePdf,
      fields: {
        title: 'Digital Proof Order Check',
        sku: 'SKU-DP-ORDER',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        supplier: 'EYG Printing',
        received: dt(2),
        review: dt(2),
        deadline: dateInput(now + 2 * day),
      },
      meta: {
        workflowType: 'digital_proof',
        proofSubtype: 'New',
        historical: true,
      },
    },
    'Marketing',
    now,
  )
  assert.equal(dp.log.length, 3)
  assert.equal(dp.log[0].at, dp.received)
  assert.equal(dp.log[1].at, dp.received)
  assert.equal(dp.log[2].at, dp.received)
  const sortedTopDown = dp.log
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => b.entry.at - a.entry.at || b.idx - a.idx)
    .map((x) => x.entry.label)
  assert.deepEqual(sortedTopDown, [
    'Marketing requested review · Quality, Arabic',
    'Procurement shared with marketing for review',
    'Supplier shared the digital proof · EYG Printing',
  ])
})

test('domain apply enforces revision digital proof media and preserves Modify Artwork previousId + brief', () => {
  assert.throws(
    () =>
      apply(
        undefined,
        {
          kind: 'create',
          owners: ['Quality'],
          fields: {
            title: 'Revision Proof Missing File',
            sku: 'SKU-REV-1',
            company: 'QFI',
            brand: 'Zain',
            category: 'Labels',
            supplier: 'Panda Printing',
            received: dt(2),
            review: dt(2),
            deadline: dateInput(now + 2 * day),
          },
          meta: {
            workflowType: 'digital_proof',
            proofSubtype: 'Revision',
            historical: true,
          },
        },
        'Marketing',
        now,
      ),
    /Attach the revised Digital Proof or provide an HTTPS link/,
  )

  const modifyProj = apply(
    undefined,
    {
      kind: 'create',
      owners: ['Design'],
      fields: {
        title: 'Zain Corn 5L',
        sku: 'SKU-MOD-1',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        supplier: '',
        received: dt(1),
        review: dt(1),
        deadline: dateInput(now + 2 * day),
        remarks: 'Update nutrition panel and net weight font size',
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'Modify',
        previousId: 'MASTER-PREV-123',
        stageVersion: 'v.2',
        designFirst: true,
        historical: true,
      },
    },
    'Marketing',
    now,
  )

  assert.equal(modifyProj.supplier, '')
  assert.equal(modifyProj.workflow?.artworkSubtype, 'Modify')
  assert.equal(modifyProj.workflow?.previousId, 'MASTER-PREV-123')
  assert.equal(modifyProj.workflow?.subStatus, 'awaiting_design_upload')
  assert.equal(
    modifyProj.workflow?.remarks,
    'Update nutrition panel and net weight font size',
  )
  assert.equal(modifyProj.workflow?.intendedSupplier, undefined)
})

test('batch inspectBatch & batchCommand validate Modify Artwork and Revision Digital Proof rules', async () => {
  const m1 = signOffArtwork(
    apply(
      undefined,
      {
        kind: 'create',
        productId: 'pid:BAT-1',
        owners: ['Design'],
        file: samplePdf,
        fields: {
          title: 'Batch Product One',
          sku: 'BAT-1',
          company: 'QFI',
          brand: 'Zain',
          category: 'Labels',
          supplier: '',
          received: dt(10),
          review: dt(10),
          deadline: dt(5),
        },
        meta: { workflowType: 'artwork', artworkSubtype: 'New', historical: true },
      },
      'Marketing',
      now,
    ),
    9,
  )
  const m2 = signOffArtwork(
    apply(
      undefined,
      {
        kind: 'create',
        productId: 'pid:BAT-2',
        owners: ['Design'],
        file: samplePng,
        fields: {
          title: 'Batch Product Two',
          sku: 'BAT-2',
          company: 'QFI',
          brand: 'Zain',
          category: 'Labels',
          supplier: '',
          received: dt(10),
          review: dt(10),
          deadline: dt(5),
        },
        meta: { workflowType: 'artwork', artworkSubtype: 'New', historical: true },
      },
      'Marketing',
      now,
    ),
    9,
  )
  const p1 = makeProduct('BAT-1', 'Batch Product One', 'Panda Printing')
  const p2 = makeProduct('BAT-2', 'Batch Product Two', 'Panda Printing')
  const pNoMaster = makeProduct('BAT-NONE', 'No Master Product', 'Panda Printing')
  const dir = catalog([p1, p2, pNoMaster], [m1, m2])

  const row1 = dir.products.find((r) => r.sku === 'BAT-1')!
  const row2 = dir.products.find((r) => r.sku === 'BAT-2')!
  const rowMissing = dir.products.find((r) => r.sku === 'BAT-NONE')!

  // Modify Artwork without brief and with ineligible row fails inspectBatch
  const badModBatch: Batch = {
    id: 'BAT-MOD-BAD',
    source: 'Manual',
    shared: baseSettings({ artworkSubtype: 'Modify', remarks: '' }),
    rows: [entry(row1), entry(rowMissing)],
  }
  const badInspect = inspectBatch(badModBatch, dir, [m1, m2], [])
  assert.equal(badInspect.ready, false)
  assert.ok(badInspect.rows[0].issue.includes('Enter modification brief'))
  assert.ok(
    badInspect.rows[1].issue.includes('Missing Master Artwork in Library'),
  )

  // Valid Modify Artwork multi-SKU batch succeeds cleanly & strips external supplier/files
  const goodModBatch: Batch = {
    id: 'BAT-MOD-OK',
    source: 'Manual',
    shared: baseSettings({
      artworkSubtype: 'Modify',
      supplier: 'ShouldBeCleared',
      remarks: 'Change barcode & bilingual ingredients across batch',
    }),
    rows: [entry(row1), entry(row2)],
  }
  const modCheck = inspectBatch(goodModBatch, dir, [m1, m2], [])
  assert.equal(modCheck.ready, true)
  assert.equal(modCheck.rows[0].version, 'v.2')

  const launchedMod = await batchCommand(
    goodModBatch,
    dir,
    [m1, m2],
    [],
    async () => ({ file: samplePng }),
  )
  assert.equal(launchedMod.batch?.rows.length, 2)
  assert.equal(launchedMod.batch?.rows[0].fields.supplier, '')
  assert.equal(launchedMod.batch?.rows[0].meta?.previousId, m1.id)
  assert.equal(launchedMod.batch?.rows[1].meta?.previousId, m2.id)
  assert.equal(
    launchedMod.batch?.rows[0].meta?.remarks,
    'Change barcode & bilingual ingredients across batch',
  )

  // Revision Digital Proof strictly requires existing Digital Proofs (Master-only rows are blocked)
  const badRevBatch: Batch = {
    id: 'BAT-REV-BAD',
    source: 'Manual',
    shared: baseSettings({
      workflowType: 'digital_proof',
      proofSubtype: 'Revision',
      supplier: 'Panda Printing',
      selectedDepts: ['Quality'],
    }),
    rows: [entry(row1), entry(row2)],
  }
  const badRevInspect = inspectBatch(badRevBatch, dir, [m1, m2], [])
  assert.equal(badRevInspect.ready, false)
  assert.ok(
    badRevInspect.rows[0].issue.includes('No Digital Proof in Library'),
  )
  assert.ok(
    badRevInspect.rows[0].issue.includes('Attach revised proof or HTTPS link'),
  )

  // Add real Digital Proofs for BAT-1 and BAT-2 with Panda Printing
  const dp1 = apply(
    undefined,
    {
      kind: 'create',
      productId: 'pid:BAT-1',
      owners: ['Quality'],
      file: samplePdf,
      fields: {
        title: 'Batch Product One',
        sku: 'BAT-1',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        supplier: 'Panda Printing',
        received: dt(5),
        review: dt(5),
        deadline: dt(2),
      },
      meta: { workflowType: 'digital_proof', proofSubtype: 'New', historical: true },
    },
    'Marketing',
    now,
  )
  const dp2 = apply(
    undefined,
    {
      kind: 'create',
      productId: 'pid:BAT-2',
      owners: ['Quality'],
      file: samplePng,
      fields: {
        title: 'Batch Product Two',
        sku: 'BAT-2',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        supplier: 'Panda Printing',
        received: dt(5),
        review: dt(5),
        deadline: dt(2),
      },
      meta: { workflowType: 'digital_proof', proofSubtype: 'New', historical: true },
    },
    'Marketing',
    now,
  )
  const dirWithDp = catalog([p1, p2, pNoMaster], [m1, m2, dp1, dp2])
  const dpRow1 = dirWithDp.products.find((r) => r.sku === 'BAT-1')!
  const dpRow2 = dirWithDp.products.find((r) => r.sku === 'BAT-2')!

  const okRevBatch: Batch = {
    ...badRevBatch,
    id: 'BAT-REV-OK',
    rows: [
      { ...entry(dpRow1), link: 'https://example.com/rev1.pdf', confirm: dp1.id },
      { ...entry(dpRow2), link: 'https://example.com/rev2.pdf', confirm: dp2.id },
    ],
  }
  // While dp1/dp2 are still In Review, even passing confirm must block launch
  const inReviewRevInspect = inspectBatch(okRevBatch, dirWithDp, [m1, m2, dp1, dp2], [])
  assert.equal(inReviewRevInspect.ready, false)
  assert.ok(inReviewRevInspect.rows[0].issue.includes('In Review workflow active'))

  // Once dp1/dp2 are Approved/Signed, Revision batch is ready immediately with no bypass
  const dp1Approved: Project = { ...dp1, signed: now - 3 * day }
  const dp2Approved: Project = { ...dp2, signed: now - 3 * day }
  const dirWithApprovedDp = catalog([p1, p2, pNoMaster], [m1, m2, dp1Approved, dp2Approved])
  const approvedDpRow1 = dirWithApprovedDp.products.find((r) => r.sku === 'BAT-1')!
  const approvedDpRow2 = dirWithApprovedDp.products.find((r) => r.sku === 'BAT-2')!
  const cleanRevBatch: Batch = {
    ...okRevBatch,
    rows: [
      { ...entry(approvedDpRow1), link: 'https://example.com/rev1.pdf' },
      { ...entry(approvedDpRow2), link: 'https://example.com/rev2.pdf' },
    ],
  }
  const okRevInspect = inspectBatch(cleanRevBatch, dirWithApprovedDp, [m1, m2, dp1Approved, dp2Approved], [])
  assert.equal(okRevInspect.ready, true)
  const launchedRev = await batchCommand(
    cleanRevBatch,
    dirWithApprovedDp,
    [m1, m2, dp1Approved, dp2Approved],
    [],
    async () => ({ file: samplePng }),
  )
  assert.equal(launchedRev.batch?.rows[0].meta?.proofSubtype, 'Revision')
  assert.equal(launchedRev.batch?.rows[0].meta?.previousId, dp1.id)
  assert.equal(
    launchedRev.batch?.rows[0].meta?.attachmentLink,
    'https://example.com/rev1.pdf',
  )
})
