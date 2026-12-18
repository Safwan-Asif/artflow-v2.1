import test from 'node:test'
import assert from 'node:assert/strict'
import { examples } from '../server/examples.ts'
import {
  activityRow,
  streamEvents,
  relative,
  streamLabel,
  compactStream,
} from '../src/activityData.ts'
import { hour } from '../src/domain.ts'

test('Stream orders by recorded time, including backdated approvals and simultaneous events', () => {
  const now = Date.now()
  const p = examples(now)[0]
  const entry = { at: now - hour, recorded: now, operator: 'Reviewer' }
  p.log = [
    {
      ...entry,
      recorded: now - 1,
      at: now,
      label: 'Review requested · Quality, Arabic',
    },
    { ...entry, label: 'Quality approved · Reviewer' },
    { ...entry, label: 'Arabic rejected · Reviewer' },
  ]
  const events = streamEvents([p])
  assert.deepEqual(
    events.map((e) => e.type),
    ['Rejections', 'Approvals', 'Requests'],
  )
  assert.deepEqual(events[1].owners, ['Quality'])
  assert.deepEqual(events[2].owners, ['Quality', 'Arabic'])
  assert.equal(new Set(events.map((e) => e.key)).size, 3)
  assert.equal(relative(1000), '1s')
  assert.equal(relative(hour), '1h')
})
test('Closed and held projects contribute no active tasks', () => {
  const rows = examples(Date.now()).map(activityRow)
  const open = rows.find((r) => r.active)
  assert.ok(open?.pending.length)
  const closed = rows.find((r) => r.p.closed)
  assert.ok(closed && !closed.active && !closed.pending.length)
  const held = activityRow({ ...open.p, state: 'On hold' })
  assert.ok(!held.active && !held.pending.length)
})

test('Compact stream gives each decision and revision its department and product', () => {
  const now = Date.now()
  const p = examples(now).find((p) => p.items[0].versions[0]?.correction)!
  p.brand = 'Zain'
  p.workflow!.productCategory = 'Sunflower oil'
  const entry = {
    at: now,
    recorded: now,
    operator: 'Test',
    item: 0,
    version: 1,
  }
  p.log = [
    'Quality approved · Reviewer',
    'Arabic rejected · Reviewer',
    'Correction received',
    'Revision uploaded',
  ].map((label, i) => ({ ...entry, label, version: i === 3 ? 2 : 1 }))
  const all = streamEvents([p])
  assert.equal(all.length, 4)
  assert.deepEqual(compactStream(all).map(streamLabel), [
    'Supplier revised – Zain Sunflower oil',
    'Arabic declined – Zain Sunflower oil',
    'Quality approved – Zain Sunflower oil',
  ])
  p.title = 'Zain Oil'
  delete p.workflow!.productCategory
  assert.equal(streamLabel(all[0]), 'Supplier revised – Zain Oil')
})
