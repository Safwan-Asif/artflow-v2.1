import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, sampleLibrary, validateRecord } from '../src/libraryData.ts'
import { examples } from '../server/examples.ts'
import { createApp } from '../server/app.ts'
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
    4,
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
  assert.equal(
    validateRecord({ ...first, company: 'Different' }, lib).kind,
    'product',
  )
  const p = projects[0]
  const result = catalog(
    [],
    [
      p,
      { ...p, id: 'new', items: [{ ...p.items[0], name: 'Sleeve' }] },
      { ...p, id: 'revision' },
    ],
  )
  assert.equal(result.products[0].journeys.length, 2)
  assert.equal(result.products[0].journeys[0].history.length, 2)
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
