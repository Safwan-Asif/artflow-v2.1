import test from 'node:test'
import assert from 'node:assert/strict'
import { approvedMaster, catalog, sampleLibrary, validateRecord } from '../src/libraryData.ts'
import { examples } from '../server/examples.ts'
import { createApp } from '../server/app.ts'
import { dateInput } from '../src/metrics.ts'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
test('SKU and supplier histories remain separate, including repeated stages', () => {
  const now = Date.now()
  const { records, projects } = sampleLibrary(now)
  const lib = catalog(records, [...projects, ...examples(now)])
  assert.equal(lib.products.length, 277)
  assert.equal(lib.suppliers.length, 16)
  const first = lib.products[0]
  assert.equal(first.journeys.length, 2)
  assert.equal(
    first.journeys.find((j) => j.supplier === 'Panda Printing')?.history.length,
    3,
  )
  assert.equal(
    first.journeys.find((j) => j.supplier === 'EYG Printing')?.history[0]
      .status,
    'In review',
  )
  assert.ok(lib.suppliers[0].products.includes(first))
  assert.throws(
    () => validateRecord({ ...first, sku: ' fgfcr013 ' }, lib),
    /already/,
  )
  assert.throws(() => validateRecord({ ...first, company: 'Different' }, lib), /already/)
  const p = projects.find((proj) => Boolean(proj.supplier))!
  const result = catalog(
    [],
    [
      p,
      { ...p, id: 'new', items: [{ ...p.items[0], name: 'Sleeve' }] },
      { ...p, id: 'revision' },
    ],
  )
  assert.equal(result.products[0].journeys.length, 1)
  assert.equal(result.products[0].journeys[0].history.length, 3)
})
test('Registration requires Marketing, rejects duplicates and survives SQLite restart', async (t) => {
  const dbPath = join(
    mkdtempSync(join(tmpdir(), 'library-test-')),
    'library.sqlite',
  )
  async function start() {
    const { app } = await createApp({ demo: true, empty: true, dbPath })
    const server = app.listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    t.after(() => {
      server.close()
    })
    return (
      'http://127.0.0.1:' +
      (server.address() as AddressInfo).port +
      '/api/projects'
    )
  }
  const url = await start()
  const register = (name: string, role = 'Marketing') =>
    fetch(url, {
      method: 'POST',
      headers: {
        'X-Artflow': '1',
        'X-Demo-Role': role,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        kind: 'register',
        fields: { kind: 'supplier', name },
      }),
    })
  assert.equal((await register('Panda', 'Admin')).status, 403)
  assert.equal((await register('Panda')).status, 200)
  assert.equal((await register(' panda ')).status, 400)
  const data = await (await fetch(await start())).json()
  assert.equal(data.library[0].name, 'Panda')
  assert.equal(data.libraryDemo, false)
  assert.equal(data.projects.length, 0)
})

test('Signed-in Admin can read both directories but only Marketing can register records', async (t) => {
  const passwords = {
    admin: crypto.randomUUID(),
    marketing: crypto.randomUUID(),
  }
  for (const [role, password] of Object.entries(passwords)) {
    const name = role.toUpperCase() + '_PASSWORD'
    const previous = process.env[name]
    process.env[name] = password
    t.after(() => {
      if (previous === undefined) delete process.env[name]
      else process.env[name] = previous
    })
  }
  const { app } = await createApp({ demo: false, dbPath: ':memory:' })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
  })
  await new Promise((resolve) => server.once('listening', resolve))
  const url =
    'http://127.0.0.1:' +
    (server.address() as AddressInfo).port +
    '/api/projects'
  const request = (
    role: keyof typeof passwords,
    fields?: Record<string, string>,
  ) =>
    fetch(url, {
      method: fields ? 'POST' : 'GET',
      headers: {
        Authorization:
          'Basic ' +
          Buffer.from(role + ':' + passwords[role]).toString('base64'),
        'X-Artflow': '1',
        'Content-Type': 'application/json',
      },
      body: fields && JSON.stringify({ kind: 'register', fields }),
    })
  const supplier = { kind: 'supplier', name: 'Panda Printing' }
  const product = {
    kind: 'product',
    company: 'QFI',
    sku: 'A001',
    title: 'Zain Corn Oil',
    brand: 'Zain',
    category: 'Oil',
    subcategory: 'Corn',
    pack: '1L',
    packaging: 'Bottle',
    supplier: supplier.name,
  }
  for (const fields of [supplier, product]) {
    assert.equal((await request('admin', fields)).status, 403)
    assert.equal((await request('marketing', fields)).status, 200)
  }
  const data = await (await request('admin')).json()
  assert.deepEqual(
    data.library.map((r: { kind: string }) => r.kind),
    ['supplier', 'product'],
  )
})

test('Only Marketing can delete workflows and reviewed workflows are protected', async (t) => {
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

  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

  const createRes = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'create',
      file: tinyPng,
      fields: {
        title: 'Mistake Workflow',
        brand: 'Zain',
        sku: 'FGOFR901',
        supplier: 'Panda Printing',
        company: 'QFI',
        category: 'Labels',
      },
      meta: {
        workflowType: 'digital_proof',
        selectedReviewDepts: ['Design', 'Quality'],
        attachmentFileName: 'proof.png',
      },
    }),
  })
  assert.equal(createRes.status, 200)
  const mistake = await createRes.json()
  const attachedId = mistake.workflow?.attachmentId
  assert.ok(attachedId)

  // Admin and Guest cannot delete workflows
  for (const role of ['Admin', 'Guest'] as const) {
    const res = await fetch(baseUrl + '/api/projects/' + encodeURIComponent(mistake.id), {
      method: 'DELETE',
      headers: headers(role),
    })
    assert.equal(res.status, 403)
  }

  // Marketing can delete an unreviewed workflow and orphan files are cleaned up
  const delOk = await fetch(baseUrl + '/api/projects/' + encodeURIComponent(mistake.id), {
    method: 'DELETE',
    headers: headers('Marketing'),
  })
  assert.equal(delOk.status, 200)
  const fileAfter = await fetch(baseUrl + '/api/files/' + encodeURIComponent(attachedId), {
    headers: headers('Admin'),
  })
  assert.equal(fileAfter.status, 404)

  // Create second workflow and record a decision on it
  const twoNow = Date.now()
  const createTwo = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'create',
      file: tinyPng,
      fields: {
        title: 'Reviewed Workflow',
        brand: 'Zain',
        sku: 'FGOFR902',
        supplier: 'Panda Printing',
        company: 'QFI',
        category: 'Labels',
        received: dateInput(twoNow - 60000),
        deadline: dateInput(twoNow + 86400000),
      },
      meta: {
        workflowType: 'digital_proof',
        selectedReviewDepts: ['Design', 'Quality'],
        historical: true,
      },
    }),
  })
  const reviewed = await createTwo.json()
  const approveRes = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'decision',
      id: reviewed.id,
      item: 0,
      revision: reviewed.log.length,
      fields: {
        owner: 'Design',
        status: 'Approved',
        reviewer: 'Nazir Abbas',
        response: dateInput(twoNow - 5000),
      },
    }),
  })
  assert.equal(approveRes.status, 200)

  const blocked = await fetch(
    baseUrl + '/api/projects/' + encodeURIComponent(reviewed.id),
    { method: 'DELETE', headers: headers('Marketing') },
  )
  assert.equal(blocked.status, 409)
})

test('only an approved master is replaced by a later approval', () => {
  const { records, projects } = sampleLibrary(Date.now())
  const base = catalog(records, projects).products[0].master!.versions[0]
  const current = { ...base, status: 'Approved', signed: 45, versionNumber: 4 }
  const revision = { ...base, status: 'In review', signed: undefined, versionNumber: 5 }
  assert.equal(approvedMaster([revision]), undefined)
  assert.equal(approvedMaster([revision, current]), current)
  assert.equal(approvedMaster([{ ...revision, status: 'Declined' }, current]), current)
  const signed = { ...revision, status: 'Approved', signed: 55 }
  assert.equal(approvedMaster([current, signed]), signed)
  const sameTimestampNewer = { ...revision, status: 'Approved', signed: 45, versionNumber: 5 }
  assert.equal(approvedMaster([current, sameTimestampNewer]), sameTimestampNewer)
  assert.equal(approvedMaster([sameTimestampNewer, current]), sameTimestampNewer)
})

test('Guest can access Approved Master Artwork files and HTTPS links while unapproved versions and supplier proofs stay restricted', async (t) => {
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
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const now = Date.now()

  // 1. Create and approve Master Artwork V1 (uploaded file)
  const createV1 = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'create',
      file: tinyPng,
      owners: ['Design'],
      fields: {
        title: 'QFM Flour 50kg',
        brand: 'QFM',
        sku: 'FGCAB001',
        company: 'QFI',
        category: 'Labels',
        received: dateInput(now - 5 * 86400000),
        review: dateInput(now - 5 * 86400000),
        deadline: dateInput(now - 1 * 86400000),
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'New',
        historical: true,
      },
    }),
  })
  assert.equal(createV1.status, 200)
  const artV1 = await createV1.json()
  const approvedFileId = artV1.workflow?.attachmentId
  assert.ok(approvedFileId)

  const approveV1 = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'decision',
      id: artV1.id,
      item: 0,
      revision: artV1.log.length,
      fields: {
        owner: 'Design',
        status: 'Approved',
        reviewer: 'Nazir Abbas',
        response: dateInput(now - 4 * 86400000),
      },
    }),
  })
  assert.equal(approveV1.status, 200)
  const decV1 = await approveV1.json()
  const signV1 = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'sign',
      id: artV1.id,
      revision: decV1.log.length,
      fields: { signed: dateInput(now - 4 * 86400000) },
    }),
  })
  assert.equal(signV1.status, 200)

  // 2. Create in-review Master Artwork V2 (must stay hidden from Guest)
  const createV2 = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'create',
      file: tinyPng,
      owners: ['Design'],
      fields: {
        title: 'QFM Flour 50kg',
        brand: 'QFM',
        sku: 'FGCAB001',
        company: 'QFI',
        category: 'Labels',
        received: dateInput(now - 2 * 86400000),
        review: dateInput(now - 2 * 86400000),
        deadline: dateInput(now + 2 * 86400000),
        confirmActive: artV1.id,
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'Modify',
        previousId: artV1.id,
        historical: true,
      },
    }),
  })
  assert.equal(createV2.status, 200, await createV2.clone().text())
  const artV2 = await createV2.json()
  const unapprovedFileId = artV2.workflow?.attachmentId
  assert.ok(unapprovedFileId)

  // 3. Create Approved Master Artwork using HTTPS link instead of file
  const createLinkMaster = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'create',
      owners: ['Design'],
      fields: {
        title: 'Linked Master Product',
        brand: 'QFM',
        sku: 'FGCAB002',
        company: 'QFI',
        category: 'Labels',
        received: dateInput(now - 5 * 86400000),
        review: dateInput(now - 5 * 86400000),
        deadline: dateInput(now - 1 * 86400000),
      },
      meta: {
        workflowType: 'artwork',
        artworkSubtype: 'New',
        attachmentLink: 'https://files.example.com/master/fgcab002.pdf',
        historical: true,
      },
    }),
  })
  assert.equal(createLinkMaster.status, 200, await createLinkMaster.clone().text())
  const linkProj = await createLinkMaster.json()
  const approveLink = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'decision',
      id: linkProj.id,
      item: 0,
      revision: linkProj.log.length,
      fields: {
        owner: 'Design',
        status: 'Approved',
        reviewer: 'Nazir Abbas',
        response: dateInput(now - 4 * 86400000),
      },
    }),
  })
  const decLink = await approveLink.json()
  const signLink = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'sign',
      id: linkProj.id,
      revision: decLink.log.length,
      fields: { signed: dateInput(now - 4 * 86400000) },
    }),
  })
  assert.equal(signLink.status, 200, await signLink.clone().text())

  // 4. Create Approved Digital Proof (supplier proof must stay hidden from Guest)
  const createProof = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'create',
      file: tinyPng,
      owners: ['Design'],
      fields: {
        title: 'QFM Flour 50kg',
        brand: 'QFM',
        sku: 'FGCAB001',
        supplier: 'Panda Printing',
        company: 'QFI',
        category: 'Labels',
        received: dateInput(now - 3 * 86400000),
        review: dateInput(now - 3 * 86400000),
        deadline: dateInput(now - 1 * 86400000),
      },
      meta: {
        workflowType: 'digital_proof',
        historical: true,
      },
    }),
  })
  assert.equal(createProof.status, 200, await createProof.clone().text())
  const proofProj = await createProof.json()
  const proofFileId = proofProj.workflow?.attachmentId
  assert.ok(proofFileId)
  const approveProof = await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'decision',
      id: proofProj.id,
      item: 0,
      revision: proofProj.log.length,
      fields: {
        owner: 'Design',
        status: 'Approved',
        reviewer: 'Nazir Abbas',
        response: dateInput(now - 2 * 86400000),
      },
    }),
  })
  const decProof = await approveProof.json()
  await fetch(baseUrl + '/api/projects', {
    method: 'POST',
    headers: headers('Marketing'),
    body: JSON.stringify({
      kind: 'sign',
      id: proofProj.id,
      revision: decProof.log.length,
      fields: { signed: dateInput(now - 2 * 86400000) },
    }),
  })

  // Verify Guest API projects payload
  const guestProjectsRes = await fetch(baseUrl + '/api/projects', {
    headers: headers('Guest'),
  })
  assert.equal(guestProjectsRes.status, 200)
  const guestData = await guestProjectsRes.json()
  const gV1 = guestData.projects.find((p: { id: string }) => p.id === artV1.id)
  const gV2 = guestData.projects.find((p: { id: string }) => p.id === artV2.id)
  const gLink = guestData.projects.find((p: { id: string }) => p.id === linkProj.id)
  const gProof = guestData.projects.find((p: { id: string }) => p.id === proofProj.id)

  assert.equal(gV1.workflow?.attachmentId, approvedFileId)
  assert.equal(gV1.items[0].versions[0].file, approvedFileId)
  assert.equal(gV2.workflow?.attachmentId, undefined)
  assert.equal(gV2.items[0].versions[0].file, undefined)
  assert.equal(
    gLink.workflow?.attachmentLink,
    'https://files.example.com/master/fgcab002.pdf',
  )
  assert.equal(gProof.workflow?.attachmentId, undefined)
  assert.equal(gProof.items[0].versions[0].file, undefined)

  // Verify Guest file endpoint authorization
  const guestApprovedFile = await fetch(
    baseUrl + '/api/files/' + encodeURIComponent(approvedFileId),
    { headers: headers('Guest') },
  )
  assert.equal(guestApprovedFile.status, 200)

  const guestUnapprovedFile = await fetch(
    baseUrl + '/api/files/' + encodeURIComponent(unapprovedFileId),
    { headers: headers('Guest') },
  )
  assert.equal(guestUnapprovedFile.status, 403)

  const guestProofFile = await fetch(
    baseUrl + '/api/files/' + encodeURIComponent(proofFileId),
    { headers: headers('Guest') },
  )
  assert.equal(guestProofFile.status, 403)
})
