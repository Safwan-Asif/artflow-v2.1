import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { headers, syncMaster } from '../server/master.ts'
import { pgRecords, type Sql } from '../server/postgres.ts'
import { examples } from '../server/examples.ts'
import { catalog } from '../src/libraryData.ts'

test('PostgreSQL master import, workflow history, duplicate prevention and Sheets retry', async () => {
  const db = new PGlite()
  try {
    await db.exec(
      readFileSync('supabase/migrations/202612200001_artflow.sql', 'utf8'),
    )
    await db.exec(readFileSync('supabase/migrations/202612210001_phase1.sql','utf8'))
    const q: Sql = async (sql, params) =>
      (await db.query<Record<string, any>>(sql, params)).rows
    const store = pgRecords(q)
    const rows = [
      [
        headers[0],
        [
          '00123',
          'Cooking oil',
          '5L',
          'Oil',
          'Corn',
          'Refined',
          'Premium',
          'Zain',
          'Promo',
          'QFI',
          'PET Bottle',
          'Inactive',
        ],
      ],
      [headers[1], ['', 'Acme']],
    ]
    const apply = () =>
      syncMaster(q, rows, async (changes) => {
        for (const c of changes) {
          const tab = rows[c.tab]
          if (c.row === undefined) tab.push(c.values)
          else c.values.forEach((v, i) => (tab[c.row!][i + c.column] = v))
        }
      })
    assert.equal((await syncMaster(q, rows)).imports, 2)
    assert.equal((await store.registrations()).length, 0)
    await assert.rejects(
      () => syncMaster(q, [[...rows[0], [' 00123 ', 'Other']], rows[1]]),
      /duplicates/,
    )
    await apply()
    assert.match(rows[1][1][0], /^SUP-/)
    assert.equal((await apply()).imports, 0)
    const p = { ...examples(Date.now())[0], sku: '00123', supplier: 'Acme' }
    await store.saveProject(p)
    await store.saveProject({ ...p, supplier: 'Acme', title: 'Revision' })
    assert.equal((await store.getProject(p.id))?.title, 'Revision')
    assert.equal((await q('select * from artflow.history')).length, 2)
    assert.equal((await q('select * from artflow.allocations')).length, 1)
    const directory = catalog(
      await store.registrations(),
      await store.listProjects(),
    )
    assert.equal(directory.products.length, 1)
    assert.equal(directory.products[0].sku, '00123')
    assert.equal(directory.products[0].promo, 'Promo')
    assert.equal(directory.products[0].variant, 'Refined')
    assert.equal(directory.products[0].company, 'QFI')
    assert.equal(directory.products[0].status, 'Inactive')
    assert.equal(directory.products[0].packaging, 'PET Bottle')
    assert.equal(directory.products[0].brand, 'Zain')
    assert.equal(directory.products[0].segment, 'Premium')
    assert.equal(rows[0][1].length, 14)
    assert.match(rows[0][1][12], /^20/)
    assert.match(rows[0][1][13], /^20/)
    assert.equal(directory.products[0].journeys.length, 1)
    await store.saveProject({
      ...p,
      id: 'second',
      productId:undefined,
      sku: '00124',
      supplier: 'Next',
    })
    await assert.rejects(
      () =>
        syncMaster(q, rows, async () => {
          throw Error('Offline')
        }),
      /Offline/,
    )
    assert.equal((await apply()).exports, 2)
    assert.equal((await apply()).exports, 0)
    rows[0][1][1] = 'Changed'
    await assert.rejects(() => apply(), /differs/)
    await store.saveFile('1', 'image/png', Buffer.from('test'))
    assert.equal((await store.getFile('1'))?.content.toString(), 'test')
  } finally {
    await db.close()
  }
})
