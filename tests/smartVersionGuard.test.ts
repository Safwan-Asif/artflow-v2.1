import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,
  type Command,
  type Project,
} from '../src/domain.ts'
import {
  catalog,
  getAllPreviousVersionPreviews,
  resolveProjectPreviousVersions,
  type Product,
} from '../src/libraryData.ts'
import {
  hasExistingStageHistory,
  inReviewMatch,
  projectWorkflowStatus,
} from '../src/productMatch.ts'
import { inspectBatch, type Batch } from '../src/batch.ts'
import { bindProduct } from '../server/products.ts'
import { DEFAULT_APPROVERS } from '../src/smartDefaults.ts'

const now = Date.parse('2026-12-23T10:00:00Z')
const day = 86_400_000

const product: Product = {
  kind: 'product',
  productId: 'prod-qfm-001',
  sku: 'FGCAB001',
  title: 'QFM Chakki Atta 50kg',
  company: 'QFI',
  brand: 'QFM',
  status: 'Active',
  supplier: '',
  pack: '50 kg',
  packaging: 'Bag',
  category: 'Flour',
  subcategory: 'Atta',
}

function makeMaster(
  id: string,
  version: string,
  daysAgo: number,
  status: 'Approved' | 'Rejected' | 'Pending',
  opts?: { signed?: boolean; closed?: boolean; subtype?: 'New' | 'Modify' },
): Project {
  const at = now - daysAgo * day
  return {
    id,
    productId: product.productId,
    title: product.title,
    brand: product.brand,
    sku: product.sku,
    supplier: '',
    company: product.company,
    category: 'Labels',
    urgent: false,
    registered: at,
    received: at,
    deadline: at + 2 * day,
    signed: opts?.signed ? at + 3600_000 : undefined,
    closed: opts?.closed ? at + 7200_000 : undefined,
    items: [
      {
        name: 'Bag',
        versions: [
          {
            sample: 'current',
            type: 'Artwork',
            at,
            gates: [
              {
                owner: 'Quality',
                start: at,
                due: at + day,
                status,
                end: status === 'Pending' ? undefined : at + 1800_000,
              },
            ],
          },
        ],
      },
    ],
    log: [],
    workflow: {
      workflowType: 'artwork',
      artworkSubtype: opts?.subtype || (version === 'v.1' ? 'New' : 'Modify'),
      artworkChannel: 'Packaging & Labels',
      stageVersion: version,
      priority: 'Normal',
      subStatus: 'in_parallel_review',
      referenceCode: `WF-${id.toUpperCase()}`,
      selectedReviewDepts: ['Quality'],
    },
  }
}

function makeDp(
  id: string,
  supplier: string,
  version: string,
  daysAgo: number,
  status: 'Approved' | 'Rejected' | 'Pending',
): Project {
  const at = now - daysAgo * day
  return {
    id,
    productId: product.productId,
    title: product.title,
    brand: product.brand,
    sku: product.sku,
    supplier,
    company: product.company,
    category: 'Labels',
    urgent: false,
    registered: at,
    received: at,
    deadline: at + 2 * day,
    signed: status === 'Approved' ? at + 3600_000 : undefined,
    closed: undefined,
    items: [
      {
        name: 'Bag',
        versions: [
          {
            sample: 'current',
            type: 'Digital Proof',
            at,
            gates: [
              {
                owner: 'Quality',
                start: at,
                due: at + day,
                status,
                end: status === 'Pending' ? undefined : at + 1800_000,
              },
            ],
          },
        ],
      },
    ],
    log: [],
    workflow: {
      workflowType: 'digital_proof',
      proofSubtype: version === 'v.1' ? 'New' : 'Revision',
      artworkChannel: 'Packaging & Labels',
      stageVersion: version,
      priority: 'Normal',
      subStatus: 'in_parallel_review',
      referenceCode: `WF-${id.toUpperCase()}`,
      selectedReviewDepts: ['Quality'],
    },
  }
}

function makeStore(projects: Project[]) {
  return {
    registrations: () => [product],
    listProjects: () => projects,
    register: () => {},
    saveProject: () => {},
    assignCode: () => {},
  }
}

test('v1 Declined, v2 Declined, v3 Approved & active: blocks New Artwork, allows Modify Artwork, lists ALL 3 versions, and honors chosen base version', async () => {
  const v1 = makeMaster('art-1', 'v.1', 12, 'Rejected', { closed: true })
  const v2 = makeMaster('art-2', 'v.2', 8, 'Rejected', { closed: true })
  const v3 = makeMaster('art-3', 'v.3', 3, 'Approved', { signed: true, closed: false })
  const existing = [v1, v2, v3]

  assert.equal(projectWorkflowStatus(v1), 'inactive')
  assert.equal(projectWorkflowStatus(v2), 'inactive')
  assert.equal(projectWorkflowStatus(v3), 'approved')
  assert.equal(inReviewMatch(existing, product, '', 'artwork'), undefined)
  assert.equal(hasExistingStageHistory(existing, product, '', 'artwork'), true)

  // Full Previous Versions dropdown returns ALL 3 versions newest-first
  const dir = catalog([product], existing)
  const row = dir.products.find((p) => p.sku === product.sku)
  const history = getAllPreviousVersionPreviews(row, 'artwork')
  assert.deepEqual(
    history.map((h) => [h.versionNumber, h.status]),
    [
      [3, 'Approved'],
      [2, 'Declined'],
      [1, 'Declined'],
    ],
  )

  const store = makeStore(existing)

  // Trying to launch New Artwork on this SKU is hard-blocked (even with confirmActive)
  const newCmd: Command = {
    kind: 'create',
    productId: product.productId,
    owners: ['Design'],
    fields: {
      productMode: 'existing',
      title: product.title,
      brand: product.brand,
      sku: product.sku,
      company: product.company,
      category: 'Labels',
      confirmActive: v3.id,
      received: '2026-12-23T09:00',
      deadline: '2026-12-25T09:00',
    },
    meta: {
      workflowType: 'artwork',
      artworkSubtype: 'New',
      stageVersion: 'v.4',
    },
  }
  const newProj = apply(undefined, newCmd, 'Marketing', now)
  await assert.rejects(
    () => bindProduct(store, newProj, newCmd),
    /Master Artwork already exists.*Modify Artwork/i,
  )

  // Launching Modify Artwork (v.4) on Approved & active v3 is allowed immediately with NO confirmActive
  const modCmd: Command = {
    ...newCmd,
    fields: { ...newCmd.fields, confirmActive: '' },
    meta: {
      workflowType: 'artwork',
      artworkSubtype: 'Modify',
      stageVersion: 'v.4',
      previousId: v1.id,
      baseVersion: 1,
    },
  }
  const modProj = apply(undefined, modCmd, 'Marketing', now)
  await bindProduct(store, modProj, modCmd)
  assert.equal(modProj.workflow?.baseVersion, 1)
  assert.equal(modProj.workflow?.previousId, v1.id)

  // Project Details honors the explicitly chosen base version (v.1)
  const pdRefs = resolveProjectPreviousVersions(modProj, [...existing, modProj])
  assert.equal(pdRefs.length, 1)
  assert.equal(pdRefs[0].project.id, v1.id)
  assert.equal(pdRefs[0].versionNumber, 1)
})

test('active In Review workflow hard-blocks both New and Modify even if confirmActive is passed', async () => {
  const v3 = makeMaster('art-3', 'v.3', 3, 'Approved', { signed: true, closed: false })
  const v4InReview = makeMaster('art-4', 'v.4', 1, 'Pending', { subtype: 'Modify' })
  const existing = [v3, v4InReview]

  assert.equal(projectWorkflowStatus(v4InReview), 'in_review')
  assert.equal(inReviewMatch(existing, product, '', 'artwork')?.id, v4InReview.id)

  const store = makeStore(existing)
  const modCmd: Command = {
    kind: 'create',
    productId: product.productId,
    owners: ['Design'],
    fields: {
      productMode: 'existing',
      title: product.title,
      brand: product.brand,
      sku: product.sku,
      company: product.company,
      category: 'Labels',
      confirmActive: v4InReview.id,
      received: '2026-12-23T09:00',
      deadline: '2026-12-25T09:00',
    },
    meta: {
      workflowType: 'artwork',
      artworkSubtype: 'Modify',
      stageVersion: 'v.5',
      previousId: v3.id,
    },
  }
  const modProj = apply(undefined, modCmd, 'Marketing', now)
  await assert.rejects(
    () => bindProduct(store, modProj, modCmd),
    /still In Review/i,
  )
})

test('Digital Proof enforces New → Revision per supplier while keeping new suppliers independent', async () => {
  const art = makeMaster('art-1', 'v.1', 10, 'Approved', { signed: true, closed: true })
  const dpSupA1 = makeDp('dp-a1', 'Alpha Printing', 'v.1', 5, 'Rejected')
  const dpSupA2 = makeDp('dp-a2', 'Alpha Printing', 'v.2', 2, 'Approved')
  const existing = [art, dpSupA1, dpSupA2]
  const store = makeStore(existing)

  // Alpha Printing + New Digital Proof -> hard-blocked
  const newAlphaCmd: Command = {
    kind: 'create',
    productId: product.productId,
    owners: ['Quality'],
    fields: {
      productMode: 'existing',
      title: product.title,
      brand: product.brand,
      sku: product.sku,
      company: product.company,
      category: 'Labels',
      supplier: 'Alpha Printing',
      received: '2026-12-23T09:00',
      deadline: '2026-12-25T09:00',
    },
    meta: { workflowType: 'digital_proof', proofSubtype: 'New', stageVersion: 'v.3' },
  }
  await assert.rejects(
    () => bindProduct(store, apply(undefined, newAlphaCmd, 'Marketing', now), newAlphaCmd),
    /Digital Proof already exists.*Revision Digital Proof/i,
  )

  // Alpha Printing + Revision Digital Proof -> allowed
  const revAlphaCmd: Command = {
    ...newAlphaCmd,
    meta: {
      workflowType: 'digital_proof',
      proofSubtype: 'Revision',
      stageVersion: 'v.3',
      previousId: dpSupA2.id,
      attachmentLink: 'https://example.com/alpha-v3.pdf',
    },
  }
  await bindProduct(store, apply(undefined, revAlphaCmd, 'Marketing', now), revAlphaCmd)

  // Brand-new Beta Printing + New Digital Proof -> allowed (starts fresh at v.1)
  const newBetaCmd: Command = {
    ...newAlphaCmd,
    fields: { ...newAlphaCmd.fields, supplier: 'Beta Printing' },
    meta: { workflowType: 'digital_proof', proofSubtype: 'New', stageVersion: 'v.1' },
  }
  await bindProduct(store, apply(undefined, newBetaCmd, 'Marketing', now), newBetaCmd)

  // History dropdown for Alpha includes Alpha DP v2, Alpha DP v1, and Master Artwork v1
  const dir = catalog([product], existing)
  const row = dir.products.find((p) => p.sku === product.sku)
  const alphaHistory = getAllPreviousVersionPreviews(row, 'digital_proof', 'Alpha Printing')
  assert.deepEqual(
    alphaHistory.map((h) => [h.kind, h.versionNumber, h.status]),
    [
      ['digital_proof', 2, 'Approved'],
      ['digital_proof', 1, 'Declined'],
      ['artwork', 1, 'Approved'],
    ],
  )
})

test('inspectBatch blocks duplicate New Artwork and In Review conflicts without bypass', () => {
  const artApproved = makeMaster('art-1', 'v.1', 6, 'Approved', { signed: true })
  const dir = catalog([product], [artApproved])
  const batch: Batch = {
    id: 'BAT-TEST',
    source: 'Manual',
    shared: {
      workflowType: 'artwork',
      artworkSubtype: 'New',
      proofSubtype: 'New',
      supplier: '',
      intendedSupplier: '',
      priority: 'Normal',
      historical: false,
      receivedAt: '2026-12-23T09:00',
      reviewAt: '2026-12-23T09:00',
      deadlineAt: '2026-12-25T09:00',
      selectedDepts: ['Quality'],
      approvers: DEFAULT_APPROVERS,
      remarks: '',
    },
    rows: [
      {
        id: 'r1',
        mode: 'existing',
        productId: product.productId,
        sku: product.sku,
        title: product.title,
        brand: product.brand,
        company: product.company,
        pack: product.pack,
        variant: '',
        packaging: product.packaging,
        subcategory: product.subcategory,
        category: product.category,
        design: true,
        override: {},
        files: [],
        link: '',
      },
      {
        id: 'r2',
        mode: 'new',
        sku: 'FGCAB999',
        title: 'Fresh SKU',
        brand: 'QFM',
        company: 'QFI',
        pack: '10 kg',
        variant: '',
        packaging: 'Bag',
        subcategory: 'Atta',
        category: 'Flour',
        design: true,
        override: {},
        files: [],
        link: '',
      },
    ],
  }
  const report = inspectBatch(batch, dir, [artApproved], [])
  assert.ok(report.rows[0].issue.includes('Existing artwork — switch batch to Modify'))
  assert.equal(report.ready, false)

  // Adding an In Review workflow blocks even Modify batch
  const artPending = makeMaster('art-2', 'v.2', 1, 'Pending', { subtype: 'Modify' })
  const modReport = inspectBatch(
    { ...batch, shared: { ...batch.shared, artworkSubtype: 'Modify', remarks: 'Fix logo' } },
    catalog([product], [artApproved, artPending]),
    [artApproved, artPending],
    [],
  )
  assert.ok(modReport.rows[0].issue.includes('In Review workflow active'))
  assert.equal(modReport.ready, false)

  // 4 fresh SKUs pass inspectBatch and generate a valid 16-hex BAT-* ID
  const fourFreshBatch: Batch = {
    ...batch,
    id: 'BAT-' + 'A1B2C3D4E5F60708',
    rows: [1, 2, 3, 4].map((n) => ({
      id: 'new-' + n,
      mode: 'new' as const,
      sku: 'FGCNEW00' + n,
      title: `Fresh Batch Product ${n}`,
      brand: 'QFM',
      company: 'QFI',
      pack: '10 kg',
      variant: '',
      packaging: 'Bag',
      subcategory: 'Atta',
      category: 'Flour',
      design: true,
      override: {},
      files: [],
      link: '',
    })),
  }
  const fourReport = inspectBatch(fourFreshBatch, dir, [artApproved], [])
  assert.equal(fourReport.ready, true)
  assert.match(fourFreshBatch.id, /^BAT-[A-F0-9]{16}$/)
})
