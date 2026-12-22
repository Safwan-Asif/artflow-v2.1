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
import { advance, nextProof } from '../src/progression.ts'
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
