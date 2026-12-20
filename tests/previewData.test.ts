import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, type Project, type Proof } from '../src/domain.ts'
import { previewSources } from '../src/previewData.ts'

function fixture() {
  const p = apply(
    undefined,
    {
      kind: 'create',
      fields: {
        title: 'Sunflower 5L',
        sku: 'FGOFR077',
        category: 'Labels',
        brand: 'Zain',
        company: 'QFI',
      },
      meta: { workflowType: 'artwork', attachmentFileName: 'front.pdf' },
      file: 'data:application/pdf;base64,AA==',
      owners: ['Marketing'],
    },
    'Marketing',
  )
  const original = p.items[0].versions[0]
  return { p, original }
}
function sources(p: Project, v?: Proof, others: Project[] = []) {
  return previewSources(p, v, new Map(others.map((row) => [row.id, row])))
}
test('latest revision has priority, earlier proofs stay inspectable and decision files are excluded', () => {
  const { p, original } = fixture()
  original.gates[0].evidence = { id: 'decision', name: 'review.pdf' }
  p.workflow!.additionalAttachments = [{ id: 'back', name: 'back.jpg' }]
  const v = { ...original, file: 'new' }
  p.items[0].versions.push(v)
  assert.deepEqual(
    sources(p, v).map((s) => [s.id, s.previous]),
    [
      ['new', false],
      [original.file, true],
      ['back', true],
    ],
  )
  assert.deepEqual(
    sources(p, original).map((s) => s.id),
    [original.file, 'back'],
  )
  assert.equal(sources(p)[0].name, 'front.pdf')
})
test('a linked external proof points back to the correct artwork and cannot loop', () => {
  const { p, original } = fixture()
  const child = fixture().p
  child.workflow!.attachmentId = undefined
  child.workflow!.attachmentLink = 'https://example.org/proof'
  child.workflow!.previousId = p.id
  p.workflow!.previousId = child.id
  const v = child.items[0].versions[0]
  delete v.file
  assert.deepEqual(
    sources(child, v, [p, child]).map((s) => [s.id, s.previous]),
    [[original.file, true]],
  )
  delete child.workflow!.previousId
  p.signed = child.received! - 100
  assert.equal(sources(child, v, [p])[0].id, original.file)
  p.supplier = 'Other'
  assert.deepEqual(sources(child, v, [p]), [])
  p.supplier = ''
  p.sku = 'Other'
  assert.deepEqual(sources(child, v, [p]), [])
})
