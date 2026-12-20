import test from 'node:test'
import assert from 'node:assert/strict'
import { extractWorkflowFromRequest } from '../server/extractWorkflow.ts'
import { entry, suggest, fileKey, type Batch } from '../src/batch.ts'
test('DeepSeek proposes separate products, keeping only item codes in the brief', async () => {
  const extracted = await extractWorkflowFromRequest(
    'Zain ZSF018 1.8L and Al Rai 3L',
    { brands: [], companies: [], suppliers: [], products: [] },
    {
      apiKey: 'mock',
      fetchImpl: async () =>
        Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  products: [
                    { sku: 'ZSF018', title: 'Zain', packSize: '1.8L' },
                    { sku: 'INVENTED', title: 'Al Rai', packSize: '3L' },
                  ],
                }),
              },
            },
          ],
        }),
    },
  )
  assert.equal(extracted.products?.length, 2)
  assert.equal(extracted.products?.[0].sku, 'ZSF018')
  assert.equal(extracted.products?.[1].sku, undefined)
})
test('Ambiguous files stay unassigned and decimal pack sizes remain distinct', () => {
  const rows = ['1.8L', '18L', '1.8L'].map((pack, i) => ({
    ...entry(),
    pack,
    brand: 'Zain',
    sku: 'SF0' + i,
  }))
  const files = ['Zain 1.8L.pdf', 'Zain 18L.pdf', 'SF02.pdf'].map(
    (name) => new File(['demo'], name),
  )
  const result = suggest({ rows } as Batch, files)
  assert.deepEqual(
    result.rows.map((r) => r.files),
    [[], [fileKey(files[1])], [fileKey(files[2])]],
  )
})
