import { ageBuckets, rejectionData, supplierPoints } from '../src/chartMetrics.ts'
import { duration as elapsed, formatHours } from '../src/metrics.ts'
import { duration as analyticsDuration } from '../src/analytics.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  count,
  csv,
  departmentsOf,
  firstPass,
  groups,
  hasSupplier,
  matches,
  pipelineMetric,
  record,
  unknown,
} from '../src/analytics.ts'
import { day, hour, type Project } from '../src/domain.ts'
const now = Date.UTC(2026, 0, 15)
const p: Project = {
  id: 'T1',
  title: 'Oil',
  category: 'Labels',
  registered: now - day,
  received: now - 2 * day,
  deadline: now + 2 * day,
  brand: 'Brand',
  sku: 'SKU',
  company: 'Co',
  supplier: '',
  urgent: false,
  items: [
    {
      name: 'Label',
      versions: [
        {
          type: 'Artwork',
          at: now - day,
          gates: [
            {
              owner: 'Quality',
              status: 'Pending',
              start: now - day,
              due: now - hour,
            },
            {
              owner: 'Arabic',
              status: 'Pending',
              start: now - day,
              due: now + day,
            },
          ],
        },
      ],
    },
  ],
  log: [],
}
test('parallel actions count once in SLA and separately in workload', () => {
  const r = record(p, now)
  assert.equal(r.health, 'Overdue')
  assert.equal(r.pending.length, 2)
  assert.deepEqual(
    departmentsOf([r]).map((d) => d.pending.length),
    [1, 1],
  )
  assert.equal(record({ ...p, state: 'Cancelled' }, now).health, 'Inactive')
  assert.equal(
    record(
      { ...p, items: [{ name: 'Label', versions: [] }], deadline: now + day },
      now,
    ).health,
    'Due soon',
  )
})
test('brand filters intersect with supplier and department and distinct SKUs exclude missing codes', () => {
  const rows = [p, { ...p, id: 'T2' }, { ...p, id: 'T3', sku: '' }].map((r) =>
    record(r, now),
  )
  assert.equal(count(rows, 'sku'), 1)
  assert.equal(groups(rows, 'brand')[0][1].length, 3)
  assert.ok(
    matches(rows[0], {
      brand: 'Brand',
      supplier: unknown,
      department: 'Quality',
    }),
  )
  assert.ok(!matches(rows[0], { brand: 'Brand', supplier: 'Other' }))
})
test('first pass includes signed reviewed workflows and examines historical rejections', () => {
  const proof = p.items[0].versions[0]
  const signed = { ...p, signed: now - hour, closed: now }
  const approved = {
    ...proof,
    gates: proof.gates.map((g) => ({
      ...g,
      status: 'Approved' as const,
      end: now - hour,
    })),
  }
  const rejected = {
    ...proof,
    gates: [
      { ...proof.gates[0], status: 'Rejected' as const, end: now - 2 * hour },
    ],
  }
  const rows = [[approved], [rejected, approved]].map((versions) =>
    record({ ...signed, items: [{ name: 'Label', versions }] }, now),
  )
  assert.equal(firstPass([...rows, record(p, now)]), '50%')
  assert.equal(rows[1].rejects.length, 1)
  assert.equal(rows[1].revisions, 1)
  assert.equal(rows[1].days, 2)
  assert.equal(firstPass([]), '—')
})
test('CSV quotes cells and protects spreadsheet formulas', () => {
  assert.equal(csv([['=1+2', 'A"B', 1]]), '"\'=1+2","A""B","1"')
})

test('pipeline counts parallel gates and drills into distinct workflows', () => {
  const row = record(p, now)
  row.pending.push({ ...row.pending[0] })
  const metric = (name: string, mode: Parameters<typeof pipelineMetric>[2]) =>
    pipelineMetric([row], name, mode, now)
  assert.equal(metric('Initiated', 'Workload').value, '1')
  assert.equal(metric('Quality', 'Workload').value, '2')
  assert.equal(metric('Quality', 'Overdue').list.length, 1)
  assert.equal(metric('Arabic', 'Overdue').value, '0')
  assert.equal(metric('Quality', 'Avg. Time').value, '—')
  assert.equal(metric('Final Sign-off', 'Workload').value, '0')
  const rejected = { ...row.pending[0], status: 'Rejected' as const, end: now }
  row.reviews.push(rejected)
  row.rejects.push(rejected)
  assert.equal(metric('Quality', 'Rework').value, '1')
  assert.equal(metric('Quality', 'Avg. Time').value, '24h')
})

test('hour metrics use days above 48 hours without rounding up to another day', () => {
  for (const [value, label] of [[48, '48h'], [49, '2+ Days'], [64, '2+ Days'], [72, '3 Days'], [72.5, '3+ Days']] as const) {
    assert.equal(formatHours(value), label)
    assert.equal(elapsed(value * hour), label)
    assert.equal(analyticsDuration(value, 'h'), label)
  }
  assert.equal(formatHours(12.5), '12.5h')
})

test('workflow aging separates day boundaries and skips closed projects', () => {
  const r = record(p, now)
  const list = [0, 2.99, 3, 6.99, 7, 9.99, 10].map(age => ({ ...r, age }))
  assert.deepEqual(ageBuckets([...list, { ...r, active: false }]).map(b => b.length), [2, 2, 2, 1])
})

test('causes count each rejection against its actual proof and department', () => {
  const proof = p.items[0].versions[0]
  const gates = proof.gates.map(g => ({ ...g, status: 'Rejected' as const }))
  const versions = [
    { ...proof, gates: [{ ...gates[0], comment: ' Copy ' }] },
    { ...proof, type: 'Digital proof', gates: [{ ...gates[0], comment: 'copy' }, gates[1]] },
  ]
  const r = record({ ...p, items: [{ name: 'Label', versions }] }, now)
  const data = rejectionData([r])
  assert.deepEqual(data.causes.map(c => [c.label, c.events.length]), [['Copy', 2], [unknown, 1]])
  assert.equal(data.matrix.get('Quality')?.get('Digital proof')?.length, 1)
  assert.equal(rejectionData([r], 'Arabic').causes.length, 1)
})

test('supplier metrics preserve missing values and exclude internal corrections', () => {
  const r = record({ ...p, supplier: 'Printer' }, now)
  const [point] = supplierPoints([{ ...r, fixes: r.pending }])
  assert.equal(point.time, undefined)
  assert.equal(point.rate, '—')
  assert.equal(point.volume, 1)
})

test('supplier analytics excludes master workflows without a printing supplier', () => {
  assert.equal(hasSupplier(record(p, now)), false)
  assert.equal(hasSupplier(record({ ...p, supplier: 'Design' }, now)), false)
  assert.equal(hasSupplier(record({ ...p, supplier: 'Panda Printing' }, now)), true)
})
