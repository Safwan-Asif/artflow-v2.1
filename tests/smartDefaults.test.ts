import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatPackSize,
  getHistoryDefaults,
  matchTitleHistory,
  parseFilename,
} from '../src/smartDefaults.ts'
import type { Project } from '../src/domain.ts'

const sampleProjects: Project[] = [
  {
    id: 'p1',
    title: 'Al Rai Corn Oil 1.8L Front Label',
    brand: 'AL RAI',
    sku: 'SKU-4012',
    supplier: 'Gulf Packaging & Printing Co.',
    company: 'Zad Holding',
    category: 'Labels',
    urgent: true,
    registered: 1730000000000,
    deadline: 1730086400000,
    items: [],
    log: [],
    workflow: {
      workflowType: 'cromalin',
      priority: 'High',
      packSize: '1.8 L',
      stageVersion: 'v.2',
      productCategory: 'Cooking Oil',
      artworkChannel: 'Packaging & Labels',
      subStatus: 'in_parallel_review',
      referenceCode: 'WF-2026-101',
      selectedReviewDepts: ['Quality', 'Arabic', 'Production'],
    },
  },
  {
    id: 'p2',
    title: 'Zain Mango Nectar 250ml Carton',
    brand: 'ZAIN',
    sku: 'SKU-5020',
    supplier: 'Oryx Labels & Sleeves',
    company: 'Zad Holding',
    category: 'Labels',
    urgent: false,
    registered: 1731000000000,
    deadline: 1731172800000,
    items: [],
    log: [],
  },
]

test('parseFilename extracts workflow type, brand, pack size, version, SKU and cleans title', () => {
  const res = parseFilename(
    'Al_Rai_Corn_Oil_1.8L_v2_Cromalin_SKU-8821_FINAL.pdf',
    sampleProjects,
  )
  assert.equal(res.workflowType, 'cromalin')
  assert.equal(res.brand, 'AL RAI')
  assert.equal(res.company, 'Zad Holding')
  assert.equal(res.packSize, '1.8 L')
  assert.equal(res.stageVersion, 'v.2')
  assert.equal(res.sku, 'SKU-8821')
  assert.equal(res.proofSubtype, 'Revision')
  assert.match(res.title || '', /Corn Oil/i)
  assert.ok(!/FINAL|cromalin|v2/i.test(res.title || ''))
})

test('parseFilename detects urgent POSM artwork', () => {
  const res = parseFilename('Dandy_POSM_Display_Stand_Urgent.png', sampleProjects)
  assert.equal(res.category, 'POSM')
  assert.equal(res.artworkChannel, 'P.O.S.M')
  assert.equal(res.priority, 'Urgent')
  assert.equal(res.brand, 'Dandy')
  assert.equal(res.company, 'Dandy')
})

test('formatPackSize normalizes common packaging units', () => {
  assert.equal(formatPackSize('250ml'), '250 ml')
  assert.equal(formatPackSize('1.8l'), '1.8 L')
  assert.equal(formatPackSize('5kg'), '5 Kg')
  assert.equal(formatPackSize('500gm'), '500 g')
})

test('getHistoryDefaults matches brand + workflowType and inherits supplier & review depts', () => {
  const hist = getHistoryDefaults(sampleProjects, 'AL RAI', 'cromalin')
  assert.equal(hist.company, 'Zad Holding')
  assert.equal(hist.supplier, 'Gulf Packaging & Printing Co.')
  assert.equal(hist.priority, 'High')
  assert.deepEqual(hist.reviewDepts, ['Quality', 'Arabic', 'Production'])
  assert.equal(hist.slaHours, 24)
})

test('matchTitleHistory ranks prefix matches first', () => {
  const matches = matchTitleHistory('zain', sampleProjects)
  assert.equal(matches.length, 1)
  assert.equal(matches[0].id, 'p2')
})
