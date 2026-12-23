import test from 'node:test'
import assert from 'node:assert/strict'
import { day, hour, type Project } from '../src/domain.ts'
import {
  buildKpiRows,
  deriveNotifications,
  emptyReadState,
  filterAndSortKpiRows,
  groupNotifications,
  summarizeKpiRows,
} from '../src/overlayData.ts'

const NOW = Date.UTC(2026, 11, 23, 10, 0) // 13:00 Qatar AST

function makeProject(partial: Partial<Project> & { id: string; title: string }): Project {
  return {
    brand: 'QFM',
    sku: 'FGCAB001',
    supplier: 'Panda Printing',
    company: 'QFI',
    category: 'Labels',
    urgent: false,
    registered: NOW - 3 * day,
    received: NOW - 3 * day,
    deadline: NOW + 2 * day,
    items: [
      {
        name: 'Bag',
        versions: [
          {
            at: NOW - 2 * day,
            type: 'Digital Proof',
            gates: [
              { owner: 'Design', start: NOW - 2 * day, due: NOW + 2 * day, status: 'Approved', end: NOW - hour },
              { owner: 'Quality', start: NOW - 2 * day, due: NOW + 2 * day, status: 'Pending' },
            ],
          },
        ],
      },
    ],
    log: [
      { label: 'Marketing initiated', at: NOW - 2 * day, recorded: NOW - 2 * day, operator: 'Sara' },
      { label: 'Approved · Design', at: NOW - hour, recorded: NOW - hour, operator: 'Nazir', item: 0, version: 1 },
    ],
    ...partial,
  }
}

const ALL_PREFS = {
  approvals: true,
  overdueTasks: true,
  rejections: true,
  emailAlerts: false,
}

test('deriveNotifications honors preference toggles, readIds, dismissedIds, and lastMarkedAllReadAt', () => {
  const overdue = makeProject({
    id: 'p-overdue',
    title: 'Overdue Bag',
    items: [
      {
        name: 'Bag',
        versions: [
          {
            at: NOW - 4 * day,
            type: 'Digital Proof',
            gates: [
              { owner: 'Quality', start: NOW - 4 * day, due: NOW - 3 * hour, status: 'Pending' },
            ],
          },
        ],
      },
    ],
    log: [
      { label: 'Declined · Design', at: NOW - 2 * hour, recorded: NOW - 2 * hour, operator: 'Nazir', item: 0, version: 1 },
      { label: 'Approved · Arabic', at: NOW - 30 * 60_000, recorded: NOW - 30 * 60_000, operator: 'Shadi', item: 0, version: 1 },
    ],
  })

  const all = deriveNotifications([overdue], NOW, ALL_PREFS, emptyReadState())
  assert.equal(all.length, 3)
  assert.equal(all[0].category, 'overdue')
  assert.equal(all.filter((n) => n.unread).length, 3)

  const noOverdue = deriveNotifications([overdue], NOW, { ...ALL_PREFS, overdueTasks: false }, emptyReadState())
  assert.equal(noOverdue.some((n) => n.category === 'overdue'), false)

  const noApprovals = deriveNotifications([overdue], NOW, { ...ALL_PREFS, approvals: false }, emptyReadState())
  assert.equal(noApprovals.some((n) => n.category === 'approval'), false)

  const noRejections = deriveNotifications([overdue], NOW, { ...ALL_PREFS, rejections: false }, emptyReadState())
  assert.equal(noRejections.some((n) => n.category === 'rejection'), false)

  const target = all[1]
  const afterRead = deriveNotifications([overdue], NOW, ALL_PREFS, {
    readIds: [target.id],
    dismissedIds: [all[2].id],
    lastMarkedAllReadAt: 0,
  })
  assert.equal(afterRead.some((n) => n.id === all[2].id), false)
  assert.equal(afterRead.find((n) => n.id === target.id)?.unread, false)

  const afterMarkAll = deriveNotifications([overdue], NOW, ALL_PREFS, {
    readIds: [],
    dismissedIds: [],
    lastMarkedAllReadAt: NOW,
  })
  assert.equal(afterMarkAll.every((n) => !n.unread), true)
})

test('groupNotifications buckets by Qatar day and stacks multiple updates per product', () => {
  const p = makeProject({
    id: 'p-stack',
    title: 'QFM Chakki Atta',
    log: [
      { label: 'Marketing initiated', at: NOW - 2 * day, recorded: NOW - 2 * day, operator: 'Sara' },
      { label: 'Uploaded proof', at: NOW - 3 * hour, recorded: NOW - 3 * hour, operator: 'Sara', item: 0, version: 1 },
      { label: 'Approved · Design', at: NOW - hour, recorded: NOW - hour, operator: 'Nazir', item: 0, version: 1 },
    ],
  })
  const items = deriveNotifications([p], NOW, ALL_PREFS, emptyReadState())
  const buckets = groupNotifications(items, NOW)
  assert.equal(buckets[0].name, 'Today')
  assert.equal(buckets[0].stacks.length, 1)
  assert.equal(buckets[0].stacks[0].items.length, 2)
  assert.equal(buckets[1].name, 'Earlier')
  assert.equal(buckets[1].stacks[0].items.length, 1)
})

test('KPI row builder summarizes urgency, filters by search/health, and sorts correctly', () => {
  const pOverdue = makeProject({
    id: 'k-1',
    title: 'Late Oil Bottle',
    brand: 'Zain',
    sku: 'FGOIL01',
    items: [
      {
        name: 'Label',
        versions: [
          {
            at: NOW - 4 * day,
            type: 'Digital Proof',
            gates: [{ owner: 'Quality', start: NOW - 4 * day, due: NOW - 5 * hour, status: 'Pending' }],
          },
        ],
      },
    ],
  })
  const pSoon = makeProject({
    id: 'k-2',
    title: 'Due Soon Pasta',
    brand: 'Alpha',
    sku: 'FGPA02',
    items: [
      {
        name: 'Box',
        versions: [
          {
            at: NOW - day,
            type: 'Digital Proof',
            gates: [{ owner: 'Arabic', start: NOW - day, due: NOW + 6 * hour, status: 'Pending' }],
          },
        ],
      },
    ],
  })
  const pSigned = makeProject({
    id: 'k-3',
    title: 'Signed Flour Bag',
    brand: 'QFM',
    sku: 'FGFL03',
    signed: NOW - 2 * hour,
    closed: NOW - 2 * hour,
  })

  const rows = buildKpiRows([pSigned, pSoon, pOverdue], NOW)
  const summary = summarizeKpiRows(rows)
  assert.equal(summary.total, 3)
  assert.equal(summary.overdue, 1)
  assert.equal(summary.dueSoon, 1)
  assert.equal(summary.approved, 1)

  const urgentOrder = filterAndSortKpiRows(rows, { health: 'All', query: '', sort: 'urgent' })
  assert.deepEqual(
    urgentOrder.map((r) => r.project.id),
    ['k-1', 'k-2', 'k-3'],
  )

  const brandOrder = filterAndSortKpiRows(rows, { health: 'All', query: '', sort: 'brand' })
  assert.deepEqual(
    brandOrder.map((r) => r.project.brand),
    ['Alpha', 'QFM', 'Zain'],
  )

  const searched = filterAndSortKpiRows(rows, { health: 'All', query: 'fgoil01', sort: 'urgent' })
  assert.equal(searched.length, 1)
  assert.equal(searched[0].project.id, 'k-1')
})
