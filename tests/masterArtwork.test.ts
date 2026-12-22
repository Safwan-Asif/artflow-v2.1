import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { PGlite } from '@electric-sql/pglite'
import {
  INTERNAL_DESIGN_OWNER,
  apply,
  day,
  isInternalDesignName,
  stage,
  type Command,
  type Project,
} from '../src/domain.ts'
import { advance } from '../src/progression.ts'
import { catalog, validateRecord } from '../src/libraryData.ts'
import { previewSources } from '../src/previewData.ts'
import { getHistoryDefaults } from '../src/smartDefaults.ts'
import { dateInput } from '../src/metrics.ts'
import { createApp } from '../server/app.ts'
import { pgRecords, type Sql } from '../server/postgres.ts'

const now = Date.parse('2026-12-24T12:00:00Z')
const date = (d: number) => dateInput(now - d * day)
const fileV1 = 'data:application/pdf;base64,JVBERg=='
const fileV2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function signOff(p: Project, d: number): Project {
  const reviewed = apply(
    p,
    {
      kind: 'decision',
      revision: p.log.length,
      fields: {
        owner: 'Design',
        status: 'Approved',
        reviewer: 'Nazir Abbas',
        response: date(d),
      },
    },
    'Marketing',
    now,
  )
  return apply(
    reviewed,
    {
      kind: 'sign',
      revision: reviewed.log.length,
      fields: { signed: date(d) },
    },
    'Marketing',
    now,
  )
}

test('New Artwork assigns internal Design owner, stores optional intendedSupplier, and rejects internal Design as external supplier', () => {
  assert.equal(isInternalDesignName(INTERNAL_DESIGN_OWNER), true)
  assert.equal(isInternalDesignName('Nazir Abbas'), true)
  assert.equal(isInternalDesignName('Panda Printing'), false)

  const newArtwork = apply(
    undefined,
    {
      kind: 'create',
      owners: ['Design'],
      file: fileV1,
      fields: {
        title: 'Zain Canola 1.8L',
        sku: 'FGOFR501',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        supplier: INTERNAL_DESIGN_OWNER,
        intendedSupplier: 'Panda Printing',
        received: date(10),
        review: date(10),
        deadline: date(5),
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'New',
        intendedSupplier: 'Panda Printing',
        historical: true,
      },
    },
    'Marketing',
    now,
  )

  assert.equal(newArtwork.supplier, '')
  assert.equal(newArtwork.workflow?.intendedSupplier, 'Panda Printing')

  assert.throws(
    () =>
      apply(
        undefined,
        {
          kind: 'create',
          owners: ['Design'],
          file: fileV1,
          fields: {
            title: 'Zain Canola Proof',
            sku: 'FGOFR501',
            company: 'QFI',
            brand: 'Zain',
            category: 'Labels',
            supplier: 'Design · Nazir Abbas',
            received: date(10),
            review: date(10),
            deadline: date(5),
          },
          meta: {
            workflowType: 'digital_proof',
            historical: true,
          },
        },
        'Marketing',
        now,
      ),
    /internal stage owner/,
  )

  const dir = catalog(
    [{ kind: 'supplier', name: 'Panda Printing', contact: '', email: '', phone: '' }],
    [newArtwork],
  )
  assert.equal(dir.products.length, 1)
  assert.equal(dir.suppliers.length, 1)
  assert.equal(dir.products[0].journeys.length, 0)
  assert.equal(dir.products[0].branches.length, 0)
  assert.equal(dir.products[0].master?.intendedSupplier, 'Panda Printing')
  assert.equal(dir.products[0].master?.versions.length, 1)
  assert.throws(
    () =>
      validateRecord(
        { kind: 'supplier', name: 'Nazir Abbas', contact: '', email: '', phone: '' },
        dir,
      ),
    /internal stage owner/,
  )

  const defaults = getHistoryDefaults([newArtwork], 'Zain', 'digital_proof')
  assert.equal(defaults.supplier, '')
  const legacyInternal = { ...newArtwork, supplier: INTERNAL_DESIGN_OWNER }
  assert.equal(getHistoryDefaults([legacyInternal], 'Zain', 'digital_proof').supplier, '')
})

test('In-place Master Artwork revision preserves v.1 history, pins earlier supplier proofs, and supports selective sharing', () => {
  const masterV1 = signOff(
    apply(
      undefined,
      {
        kind: 'create',
        owners: ['Design'],
        file: fileV1,
        fields: {
          title: 'Zain Sunflower 5L',
          sku: 'FGOFR777',
          company: 'QFI',
          brand: 'Zain',
          category: 'Labels',
          packaging: 'Bottle',
          intendedSupplier: 'Panda Printing',
          received: date(12),
          review: date(11),
          deadline: date(9),
        },
        meta: {
          workflowType: 'artwork',
          artworkSubtype: 'New',
          intendedSupplier: 'Panda Printing',
          attachmentFileName: 'sunflower_v1.pdf',
          historical: true,
        },
      },
      'Marketing',
      now,
    ),
    10,
  )

  const sharePandaV1 = advance(
    masterV1,
    {
      kind: 'create',
      id: masterV1.id,
      revision: masterV1.log.length,
      owners: ['Design'],
      file: fileV1,
      fields: {
        supplier: 'Panda Printing',
        artworkVersion: '1',
        received: date(9),
        communicated: date(9),
        deadline: date(7),
      },
      meta: { historical: true },
    },
    'Marketing',
    now,
  )

  assert.equal(sharePandaV1.child.workflow?.sharedFrom?.artworkVersion, 1)
  assert.equal(sharePandaV1.child.workflow?.sharedFrom?.artworkId, masterV1.id)
  assert.equal(sharePandaV1.parent.closed, now - 9 * day)

  // Duplicate share of v.1 to Panda Printing is blocked
  assert.throws(
    () =>
      advance(
        sharePandaV1.parent,
        {
          kind: 'create',
          id: masterV1.id,
          revision: sharePandaV1.parent.log.length,
          owners: ['Design'],
          file: fileV1,
          fields: {
            supplier: 'Panda Printing',
            artworkVersion: '1',
            received: date(8),
            communicated: date(8),
            deadline: date(6),
          },
          meta: { historical: true },
        },
        'Marketing',
        now,
      ),
    /already has a linked proof/i,
  )

  // Revise Master Artwork in place to v.2 while Panda v.1 proof is retained
  const revisedDraft = apply(
    sharePandaV1.parent,
    {
      kind: 'revise',
      id: masterV1.id,
      revision: sharePandaV1.parent.log.length,
      owners: ['Design'],
      file: fileV2,
      fields: {
        received: date(6),
        review: date(6),
        deadline: date(3),
        notes: 'Updated nutrition table',
      },
      meta: {
        attachmentFileName: 'sunflower_v2.png',
        historical: true,
      },
    },
    'Marketing',
    now,
  )

  assert.equal(revisedDraft.items[0].versions.length, 2)
  assert.equal(revisedDraft.signed, undefined)
  assert.equal(revisedDraft.closed, undefined)
  assert.equal(stage(revisedDraft), 'In review')
  assert.equal(revisedDraft.items[0].versions[0].gates[0].status, 'Approved')
  assert.equal(revisedDraft.items[0].versions[1].gates[0].status, 'Pending')

  const masterV2 = signOff(revisedDraft, 5)

  // Panda's proof stays pinned to Master Artwork v.1
  const pandaSources = previewSources(
    sharePandaV1.child,
    sharePandaV1.child.items[0].versions[0],
    new Map([
      [masterV2.id, masterV2],
      [sharePandaV1.child.id, sharePandaV1.child],
    ]),
  )
  assert.equal(pandaSources.some((s) => s.id === masterV2.items[0].versions[0].file), true)
  assert.equal(pandaSources.some((s) => s.id === masterV2.items[0].versions[1].file), false)

  // Share v.2 with EYG Printing selectively without touching Panda v.1
  const shareEygV2 = advance(
    masterV2,
    {
      kind: 'create',
      id: masterV2.id,
      revision: masterV2.log.length,
      owners: ['Design'],
      file: fileV2,
      fields: {
        supplier: 'EYG Printing',
        artworkVersion: '2',
        received: date(4),
        communicated: date(4),
        deadline: date(2),
      },
      meta: { historical: true },
    },
    'Marketing',
    now,
  )
  assert.equal(shareEygV2.child.workflow?.sharedFrom?.artworkVersion, 2)

  // Modify Artwork on same SKU merges into the single Master Artwork history
  const modifyArt = signOff(
    apply(
      undefined,
      {
        kind: 'create',
        owners: ['Design'],
        file: fileV1,
        fields: {
          title: 'Zain Sunflower 5L',
          sku: 'FGOFR777',
          company: 'QFI',
          brand: 'Zain',
          category: 'Labels',
          packaging: 'Bottle',
          supplier: 'EYG Printing',
          received: date(3),
          review: date(3),
          deadline: date(1),
        },
        meta: {
          workflowType: 'artwork',
          artworkSubtype: 'Modify',
          historical: true,
        },
      },
      'Marketing',
      now,
    ),
    2,
  )

  const dir = catalog(
    [],
    [shareEygV2.parent, sharePandaV1.child, shareEygV2.child, modifyArt],
  )
  assert.equal(dir.products.length, 1)
  const row = dir.products[0]
  assert.ok(row.master)
  assert.equal(row.master.primary?.p.id, shareEygV2.parent.id)
  assert.equal(row.master.versions.length, 3)
  assert.equal(row.branches.length, 2)

  const pandaBranch = row.branches.find((b) => b.supplier === 'Panda Printing')
  const eygBranch = row.branches.find((b) => b.supplier === 'EYG Printing')
  assert.equal(pandaBranch?.sharedArtwork?.version, 1)
  assert.equal(pandaBranch?.outdated, true)
  assert.equal(eygBranch?.sharedArtwork?.version, 2)
  assert.equal(eygBranch?.outdated, false)
})

test('Guest responses strip intendedSupplier, sharedFrom, and nextStages while Admin/Marketing keep them', async (t) => {
  const { app } = await createApp({ demo: true, empty: true, dbPath: ':memory:' })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
  })
  await new Promise((resolve) => server.once('listening', resolve))
  const baseUrl = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const headers = (role: 'Admin' | 'Marketing' | 'Guest') => ({
    'X-Artflow': '1',
    'X-Demo-Role': role,
    'Content-Type': 'application/json',
  })

  const createRes = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'create',
      file: fileV2,
      owners: ['Design'],
      fields: {
        title: 'Zain Corn 1L',
        sku: 'FGOFR888',
        company: 'QFI',
        brand: 'Zain',
        category: 'Labels',
        intendedSupplier: 'Panda Printing',
        received: date(6),
        review: date(6),
        deadline: date(2),
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'New',
        intendedSupplier: 'Panda Printing',
        historical: true,
      },
    }),
  })
  assert.equal(createRes.status, 200)
  const art = (await createRes.json()) as Project

  const approveRes = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'decision',
      id: art.id,
      item: 0,
      revision: art.log.length,
      fields: {
        owner: 'Design',
        status: 'Approved',
        reviewer: 'Nazir Abbas',
        response: date(5),
      },
    }),
  })
  const approved = (await approveRes.json()) as Project

  const signRes = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'sign',
      id: art.id,
      revision: approved.log.length,
      fields: { signed: date(5) },
    }),
  })
  const signed = (await signRes.json()) as Project

  const shareRes = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'create',
      id: signed.id,
      revision: signed.log.length,
      file: fileV2,
      owners: ['Design'],
      fields: {
        supplier: 'Panda Printing',
        artworkVersion: '1',
        received: date(4),
        communicated: date(4),
        deadline: date(2),
      },
      meta: { historical: true },
    }),
  })
  assert.equal(shareRes.status, 200)

  const guestData = await (
    await fetch(baseUrl + '/api/projects', { headers: headers('Guest') })
  ).json()
  const adminData = await (
    await fetch(baseUrl + '/api/projects', { headers: headers('Admin') })
  ).json()

  const guestArt = guestData.projects.find((p: Project) => p.id === signed.id)
  const guestProof = guestData.projects.find((p: Project) => p.id !== signed.id)
  const adminArt = adminData.projects.find((p: Project) => p.id === signed.id)
  const adminProof = adminData.projects.find((p: Project) => p.id !== signed.id)

  assert.equal(guestArt.workflow?.intendedSupplier, undefined)
  assert.equal(guestArt.workflow?.nextStages, undefined)
  assert.equal(guestProof.workflow?.sharedFrom, undefined)

  assert.equal(adminArt.workflow?.intendedSupplier, 'Panda Printing')
  assert.equal(adminArt.workflow?.nextStages?.length, 1)
  assert.equal(adminProof.workflow?.sharedFrom?.artworkVersion, 1)
})

test('Postgres sync persists artflow.artwork_shares and excludes internal Design from supplier tables', async () => {
  const db = new PGlite()
  try {
    await db.exec(
      readFileSync('supabase/migrations/202612200001_artflow.sql', 'utf8'),
    )
    await db.exec(
      readFileSync('supabase/migrations/202612210001_phase1.sql', 'utf8'),
    )
    await db.exec(
      readFileSync(
        'supabase/migrations/202612210002_master_artwork_shares.sql',
        'utf8',
      ),
    )
    const q: Sql = async (sql, params) =>
      (await db.query<Record<string, any>>(sql, params)).rows
    const store = pgRecords(q)

    const master = signOff(
      apply(
        undefined,
        {
          kind: 'create',
          owners: ['Design'],
          file: fileV1,
          fields: {
            title: 'Master Share PG',
            sku: 'PG900',
            company: 'QFI',
            brand: 'Zain',
            category: 'Labels',
            supplier: INTERNAL_DESIGN_OWNER,
            received: date(8),
            review: date(8),
            deadline: date(4),
          },
          meta: {
            workflowType: 'artwork',
            artworkSubtype: 'New',
            historical: true,
          },
        },
        'Marketing',
        now,
      ),
      7,
    )

    await store.saveProject(master)
    const shared = advance(
      master,
      {
        kind: 'create',
        id: master.id,
        revision: master.log.length,
        owners: ['Design'],
        file: fileV1,
        fields: {
          supplier: 'Panda Printing',
          received: date(6),
          communicated: date(6),
          deadline: date(2),
        },
        meta: { historical: true },
      },
      'Marketing',
      now,
    )

    await store.saveProject(shared.parent)
    await store.saveProject(shared.child)

    const suppliers = await q("select body->>'name' as name from artflow.suppliers")
    assert.deepEqual(
      suppliers.map((s) => s.name),
      ['Panda Printing'],
    )

    const allocations = await q('select * from artflow.allocations')
    assert.equal(allocations.length, 1)

    const shares = await q('select * from artflow.artwork_shares')
    assert.equal(shares.length, 1)
    assert.equal(shares[0].artwork_project_id, master.id)
    assert.equal(shares[0].artwork_version, 1)
    assert.equal(shares[0].supplier_key, 'panda printing')
    assert.equal(shares[0].proof_project_id, shared.child.id)
  } finally {
    await db.close()
  }
})
