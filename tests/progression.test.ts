import assert from 'node:assert/strict'
import test from 'node:test'
import {
  apply,
  actions,
  day,
  stage,
  workflowStart,
  type Project,
  type Command,
} from '../src/domain.ts'
import { catalog } from '../src/libraryData.ts'
import { advance, nextProof, linkSource } from '../src/progression.ts'
import { dateInput } from '../src/metrics.ts'
const now = Date.parse('2026-12-24T12:00:00Z')
const date = (d: number) => dateInput(now - d * day)
const file = 'data:application/pdf;base64,JVBERg=='
const artwork: Command = {
  kind: 'create',
  fields: {
    received: date(12),
    review: date(11),
    deadline: date(7),
    title: 'Oil',
    sku: 'SKU',
    category: 'Labels',
    company: 'QFI',
    brand: 'Zain',
    packaging: 'Bottle',
  },
  owners: ['Marketing'],
  file,
  meta: { workflowType: 'artwork', historical: true, stageVersion: 'v.4' },
}
const start = apply(undefined, artwork, 'Operator', now)
function record(p: Project, kind: Command['kind'], fields: Command['fields']) {
  return apply(p, { kind, revision: p.log.length, fields }, 'Operator', now)
}
function approve(p: Project, d: number) {
  const reviewed = record(p, 'decision', {
    owner: 'Marketing',
    status: 'Approved',
    reviewer: 'Reviewer',
    response: date(d),
  })
  return record(reviewed, 'sign', { signed: date(d) })
}
function proceed(p: Project, supplier: string, d: number) {
  return advance(
    p,
    {
      kind: 'create',
      id: p.id,
      revision: p.log.length,
      file,
      owners: ['Marketing'],
      fields: {
        supplier,
        received: date(d),
        communicated: date(d),
        deadline: date(d - 1),
      },
      meta: { historical: true },
    },
    'Operator',
    now,
  )
}
test('historical review respects original SLA and records actual entry time', () => {
  assert.equal(stage(start), 'In review')
  assert.equal(workflowStart(start), now - 12 * day)
  assert.equal(actions(start)[0].gate.due, now - 7 * day)
  assert.equal(start.log.at(-1)?.at, now - 11 * day)
  assert.equal(start.log.at(-1)?.recorded, now)
  assert.throws(
    () =>
      apply(
        undefined,
        { ...artwork, meta: { ...artwork.meta, historical: false } },
        'Operator',
        now,
      ),
    /deadline/,
  )
  assert.equal(
    stage(
      apply(
        undefined,
        { ...artwork, meta: { ...artwork.meta, designFirst: true } },
        'Operator',
        now,
      ),
    ),
    'New requests',
  )
  assert.throws(() => proceed(start, 'Printer', 5), /Sign off/)
})
test('decline allows optional remarks and keeps evidence on the rejected version', () => {
  const fields = {
    owner: 'Marketing',
    status: 'Rejected',
    reviewer: 'Reviewer',
    response: date(10),
    sent: date(10),
    due: date(8),
    correction: 'Design',
  }
  const optionalDecline = record(start, 'decision', fields)
  assert.equal(optionalDecline.items[0].versions[0].gates[0].status, 'Rejected')
  assert.equal(optionalDecline.items[0].versions[0].gates[0].comment, '')
  const rejected = apply(
    start,
    {
      kind: 'decision',
      revision: start.log.length,
      fields: { ...fields, comment: 'Change text', evidenceName: 'notes.pdf' },
      file,
    },
    'Operator',
    now,
  )
  const revision = apply(
    rejected,
    {
      kind: 'upload',
      revision: rejected.log.length,
      fields: {
        proof: 'Artwork',
        artwork: date(9),
        review: date(9),
        due: date(7),
      },
      owners: ['Marketing'],
      file,
    },
    'Operator',
    now,
  )
  assert.equal(
    revision.items[0].versions[0].gates[0].evidence?.name,
    'notes.pdf',
  )
  assert.equal(revision.items[0].versions[1].gates[0].evidence, undefined)
  assert.equal(stage(revision), 'In review')
})
test('linked suppliers share approved artwork but retain separate proofs through cylinder', () => {
  const signed = approve(start, 10)
  assert.throws(() => proceed(signed, 'Panda', 11))
  const first = proceed(signed, 'Panda', 9)
  assert.equal(first.parent.closed, now - 9 * day)
  assert.equal(first.child.workflow?.stageVersion, 'v.4')
  assert.equal(first.child.workflow?.packaging, 'Bottle')
  assert.throws(() => proceed(first.parent, ' PANDA ', 8), /already/)
  const other = proceed(first.parent, 'EYG', 8)
  const cromalin = proceed(approve(first.child, 8), 'Other', 7)
  const cylinder = proceed(approve(cromalin.child, 6), 'Other', 5)
  assert.equal(cylinder.child.workflow?.workflowType, 'cylinder_proof')
  assert.equal(cylinder.child.supplier, 'Panda')
  assert.equal(nextProof(approve(cylinder.child, 4)), undefined)
  const row = catalog(
    [],
    [
      other.parent,
      other.child,
      cromalin.parent,
      cylinder.parent,
      cylinder.child,
    ],
  ).products[0]
  const stages = (name: string) =>
    row.journeys
      .find((j) => j.supplier === name)
      ?.history.map((h) => h.stage)
      .sort()
  assert.deepEqual(stages('Panda'), [0, 1, 2, 3])
  assert.deepEqual(stages('EYG'), [0, 1])
})

test('a design-first project can reuse its original proof without a second upload', () => {
  const p = apply(
    undefined,
    { ...artwork, meta: { ...artwork.meta, designFirst: true } },
    'Operator',
    now,
  )
  const reviewed = apply(
    p,
    {
      kind: 'upload',
      revision: p.log.length,
      owners: ['Marketing'],
      fields: {
        reuse: 'on',
        proof: 'Artwork',
        artwork: date(11),
        review: date(10),
        due: date(9),
      },
    },
    'Operator',
    now,
  )
  assert.ok(reviewed.items[0].versions[0].file)
  assert.equal(reviewed.items[0].versions[0].file, p.workflow?.attachmentId)
})

test('pending-code design upload, historical review, revision and supplier wait', () => {
  const draft = apply(undefined, {
    ...artwork, file: undefined, fields: {...artwork.fields, sku: ''},
    meta: {...artwork.meta, stageVersion:'v.1', designFirst:true, artworkSubtype:'New'},
  }, 'Marketing', now)
  draft.productId = 'pending-id'
  assert.equal(actions(draft)[0].gate.owner,'Design')
  assert.equal(draft.items[0].versions.length,0)
  function upload(p:Project, received:number, review:number, due:number) {
    return apply(p, {
      kind:'upload', file, revision:p.log.length, owners:['Quality','Marketing'],
      fields:{artwork:date(received),review:date(review),due:date(due)},
    }, 'Marketing', now)
  }
  assert.throws(()=>upload(draft,10,11,8), /before artwork/)
  assert.throws(()=>upload(draft,10,9,10), /deadline/)
  const v1 = upload(draft,11,10,8)
  assert.equal(v1.sku,'')
  assert.equal(v1.productId,draft.productId)
  assert.equal(v1.items[0].versions[0].at, now-11*day)
  assert.equal(actions(v1)[0].gate.due,now-8*day)
  assert.deepEqual(v1.workflow?.selectedReviewDepts,['Quality','Marketing'])
  const rejected=record(v1,'decision',{owner:'Quality',status:'Rejected',correction:'Design',response:date(9),sent:date(9),due:date(7)})
  const v2=upload(rejected,8,7,6)
  assert.equal(v2.items[0].versions.length,2)
  assert.equal(v2.items[0].versions[0].file,v1.items[0].versions[0].file)
  assert.notEqual(v2.items[0].versions[1].file,v1.items[0].versions[0].file)
  const signed=approve(record(v2,'decision',{owner:'Quality',status:'Approved',response:date(6)}),6)
  const {child}=advance(signed,{
    kind:'create',id:signed.id,revision:signed.log.length,owners:['Quality'],
    fields:{supplier:'Panda Printing',communicated:date(5),received:date(5),deadline:date(3)},
    meta:{historical:true,subStatus:'awaiting_supplier_upload'},
  },'Marketing',now)
  assert.equal(child.productId,draft.productId)
  assert.equal(actions(child)[0].gate.owner,'Supplier')
  assert.equal(child.items[0].versions.length,0)
  const proof=upload(child,4,3,1)
  assert.equal(proof.workflow?.subStatus,'in_parallel_review')
  assert.equal(proof.items[0].versions[0].artworkVersion,2)
  assert.equal(stage(proof),'In review')
})

test('New Workflow pins the selected signed artwork and rejects invalid references', () => {
  const master = { ...approve(start, 9), productId: 'product' }
  const { child } = proceed(master, 'Panda', 8)
  Reflect.deleteProperty(child.workflow!, 'sharedFrom')
  assert.throws(() => linkSource({ ...child, productId: 'wrong' }, master, '4'), /same product/)
  assert.throws(() => linkSource(child, master, '3'), /approved version/)
  assert.throws(() => linkSource(child, master, '5'), /approved version/)
  assert.throws(() => linkSource(child, { ...master, signed: undefined }, '4'), /signed master/)
  const parent = linkSource(child, master, '4')
  assert.equal(child.workflow?.sharedFrom?.artworkFileId, master.items[0].versions[0].file)
  assert.equal(child.items[0].versions[0].artworkVersion, 4)
  assert.equal(parent?.workflow?.nextStages?.[0].id, child.id)
  assert.throws(() => linkSource(child, master, '4'), /already has/)
})
