import test from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { pgRecords, type Sql } from '../server/postgres.ts'
import { bindProduct, assignProduct } from '../server/products.ts'
import { apply, type Command } from '../src/domain.ts'
import { advance } from '../src/progression.ts'
import { catalog } from '../src/libraryData.ts'
import { dateInput } from '../src/metrics.ts'
import { syncMaster, headers } from '../server/master.ts'
const now = Date.now()
const launch: Command = {
  kind: 'create',
  meta: { workflowType: 'artwork', packSize: '3L' },
  file: 'data:application/pdf;base64,QQ==',
  owners: ['Marketing'],
  fields: {
    category: 'Labels',
    productMode: 'pending',
    company: 'QFI',
    brand: 'Test',
    title: 'Test Oil 3L',
    supplier: 'Printer',
  },
}
const migration = (name: string) =>
  readFileSync('supabase/migrations/' + name + '.sql', 'utf8')
test('phase one migrates a populated master and assigns a pending code across linked history', async () => {
  const db = new PGlite()
  try {
    const q: Sql = async (sql, args) =>
      (await db.query<Record<string, any>>(sql, args)).rows
    await db.exec(migration('202612200001_artflow'))
    const legacy = apply(
      undefined,
      { ...launch, fields: { ...launch.fields, sku: 'OLD1' } },
      'Marketing',
      now,
    )
    await q(
      "insert into artflow.products(code,body,synced_at) select 'old'||i,jsonb_build_object('kind','product','sku','OLD'||i,'title','Old '||i),now() from generate_series(1,392)i",
    )
    await q(
      'insert into artflow.suppliers values(\'printer\',\'SUP\',\'{"kind":"supplier","name":"Printer"}\',now(),now())',
    )
    await q("insert into artflow.allocations values('old1','printer')")
    await q(
      "insert into artflow.projects(id,code,name_key,body) values($1,'old1','printer',$2)",
      [legacy.id, JSON.stringify(legacy)],
    )
    await q("insert into artflow.files values('old','image/png','A')")
    await db.exec(migration('202612210001_phase1'))
    await db.exec(migration('202612210002_master_artwork_shares'))
    const tx = pgRecords(q)
    assert.equal((await tx.registrations()).length, 393)
    assert.equal((await q('select * from artflow.history')).length, 1)
    assert.equal((await tx.getFile('old'))?.content.toString(), 'A')
    assert.equal(
      (await tx.getProject(legacy.id))?.productId,
      (await q("select product_id from artflow.products where code='old1'"))[0]
        .product_id,
    )
    const p = apply(undefined, launch, 'Marketing', now)
    await bindProduct(tx, p, launch)
    await tx.saveProject(p)
    const id = p.productId!
    assert.ok(id)
    await assert.rejects(
      () => bindProduct(tx, apply(undefined, launch, 'Marketing', now), launch),
      /Matching product/,
    )
    const another = {
      ...launch,
      productId: id,
      fields: { ...launch.fields, productMode: 'existing' },
    }
    await assert.rejects(
      () =>
        bindProduct(tx, apply(undefined, another, 'Marketing', now), another),
      /still In Review/,
    )
    assert.equal((await syncMaster(q, [[headers[0]], [headers[1]]])).exports, 0)
    const when = dateInput(now + 10000)
    const reviewed = apply(
      p,
      {
        kind: 'decision',
        revision: p.log.length,
        fields: {
          owner: 'Marketing',
          status: 'Approved',
          reviewer: 'QA',
          response: when,
        },
      },
      'Marketing',
      now + 20000,
    )
    const signed = apply(
      reviewed,
      { kind: 'sign', revision: reviewed.log.length, fields: { signed: when } },
      'Marketing',
      now + 20000,
    )
    const { parent, child } = advance(
      signed,
      {
        kind: 'create',
        id: p.id,
        revision: signed.log.length,
        fields: { supplier: 'Printer B', communicated: when, received: when },
        owners: ['Quality'],
        file: launch.file,
      },
      'Marketing',
      now + 30000,
    )
    await tx.saveProject(parent)
    await tx.saveProject(child)
    await assert.rejects(
      () => assignProduct(tx, id, 'old1', 'Marketing'),
      /already/,
    )
    assert.equal((await assignProduct(tx, id, '00078', 'Marketing')).updated, 2)
    await assert.rejects(
      () => assignProduct(tx, id, 'other', 'Marketing'),
      /already/,
    )
    const linked = (await tx.listProjects()).filter(
      (row) => row.productId === id,
    )
    assert.ok(linked.every((row) => row.sku === '00078'))
    assert.deepEqual(linked.find((row) => row.id === p.id)?.items, parent.items)
    assert.equal(
      (await q('select * from artflow.allocations where product_id=$1', [id]))
        .length,
      2,
    )
    assert.equal(catalog(await tx.registrations(), linked).products.length, 393)
    assert.equal(
      (
        await q(
          "select count(*)::int n from artflow.history where body->>'sku'=''",
        )
      )[0].n,
      3,
    )
    assert.equal((await syncMaster(q, [[headers[0]], [headers[1]]])).exports, 2)
  } finally {
    await db.close()
  }
})
