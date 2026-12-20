import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../server/app.ts'
import {
  extractWorkflowFromRequest,
  heuristicExtractWorkflow,
  sanitizeExtractedWorkflow,
  type CatalogHints,
} from '../server/extractWorkflow.ts'

const hints: CatalogHints = {
  companies: ['Zad Holding', 'QFI', 'QFM', 'QBake', 'Dandy'],
  brands: ['AL RAI', 'ZAIN', 'Zad', 'QBake', 'Dandy'],
  suppliers: [
    'Gulf Packaging & Printing Co.',
    'Panda Printing',
    'Oryx Labels & Sleeves',
  ],
  products: [
    {
      sku: 'FGFCR013',
      title: 'Zain Corn Oil 5L',
      brand: 'ZAIN',
      company: 'QFI',
      pack: '5 L',
      category: 'Cooking Oil',
      packaging: '5L Jerrycan Label',
    },
  ],
}

describe('extractWorkflow', () => {
  it('sanitizes and normalizes DeepSeek JSON output', () => {
    const out = sanitizeExtractedWorkflow({
      title: '  Al Rai Sunflower Oil Front Label  ',
      sku: 'fgfcr013',
      brand: 'AL RAI',
      company: 'Zad Holding',
      packSize: '1.8ltr',
      workflowType: 'Digital Proof',
      submissionType: 'Revision',
      artworkChannel: 'packaging & labels',
      priority: 'rush',
      stageVersion: 'rev 3',
      selectedDepts: ['Quality', 'Arabic', 'UnknownDept', 'quality'],
      deadlineHours: 24,
      remarks: 'Update Arabic nutrition panel and barcode.',
    })

    assert.equal(out.title, 'Al Rai Sunflower Oil Front Label')
    assert.equal(out.sku, 'FGFCR013')
    assert.equal(out.packSize, '1.8 L')
    assert.equal(out.workflowType, 'digital_proof')
    assert.equal(out.proofSubtype, 'Revision')
    assert.equal(out.artworkSubtype, 'Modify')
    assert.equal(out.artworkChannel, 'Packaging & Labels')
    assert.equal(out.priority, 'Urgent')
    assert.equal(out.stageVersion, 'v.3')
    assert.deepEqual(out.selectedDepts, ['Quality', 'Arabic'])
    assert.equal(out.deadlineHours, 24)
  })

  it('extracts structured details from messy freeform emails and scribbles', () => {
    const messy = `Hi team,
Urgent!! Need a cromalin proof v2 for FGFCR013 AL RAI corn oil 5L.
Supplier is Gulf Packaging & Printing Co.
Please ask Quality and Arabic to check barcode & nutrition table.`

    const out = heuristicExtractWorkflow(messy, hints)
    assert.equal(out.sku, 'FGFCR013')
    assert.equal(out.workflowType, 'cromalin')
    assert.equal(out.priority, 'Urgent')
    assert.equal(out.packSize, '5 L')
    assert.equal(out.stageVersion, 'v.2')
    assert.equal(out.supplier, 'Gulf Packaging & Printing Co.')
    assert.deepEqual(out.selectedDepts, ['Quality', 'Arabic'])
  })

  it('calls DeepSeek API when key is provided and merges validated fields', async () => {
    let calledUrl = ''
    let calledAuth = ''
    const mockFetch: typeof fetch = async (input, init) => {
      calledUrl = String(input)
      calledAuth = String((init?.headers as Record<string, string>)?.Authorization || '')
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: 'Zain Corn Oil 5L Updated Label',
                  sku: 'FGFCR013',
                  brand: 'ZAIN',
                  company: 'Zad Holding',
                  packSize: '5 L',
                  supplier: 'Panda Printing',
                  workflowType: 'digital_proof',
                  submissionType: 'Revision',
                  priority: 'High',
                  remarks: 'Nutrition table font bumped to 8pt',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    const res = await extractWorkflowFromRequest(
      'pls run urgent digital proof revision for zain 5l oil panda printing',
      hints,
      { apiKey: 'test-deepseek-key', fetchImpl: mockFetch },
    )

    assert.equal(calledUrl, 'https://api.deepseek.com/chat/completions')
    assert.equal(calledAuth, 'Bearer test-deepseek-key')
    assert.equal(res.source, 'deepseek')
    assert.equal(res.model, 'deepseek-chat')
    assert.equal(res.extracted.sku,undefined)
    assert.equal(res.extracted.title, 'Zain Corn Oil 5L Updated Label')
    assert.equal(res.extracted.workflowType, 'digital_proof')
    assert.equal(res.extracted.supplier, 'Panda Printing')
  })

  it('falls back cleanly when API key is missing or upstream fails', async () => {
    const noKey = await extractWorkflowFromRequest(
      'Zain 5L oil digital proof Panda Printing',
      hints,
      { apiKey: '' },
    )
    assert.equal(noKey.source, 'fallback')
    assert.equal(noKey.reason, 'missing_api_key')
    assert.equal(noKey.extracted.brand, 'ZAIN')

    const upstreamFail = await extractWorkflowFromRequest(
      'Zain 5L oil digital proof',
      hints,
      {
        apiKey: 'test-key',
        fetchImpl: async () => new Response('rate limit', { status: 429 }),
      },
    )
    assert.equal(upstreamFail.source, 'fallback')
    assert.equal(upstreamFail.reason, 'upstream_error')
    assert.equal(upstreamFail.extracted.packSize, '5 L')
  })

  it('enforces Marketing role, CSRF header, and payload validation on POST /api/workflow/extract', async () => {
    const { app } = await createApp({ dev: false, demo: true, empty: true })
    const server = app.listen(0)
    try {
      const addr = server.address() as { port: number }
      const url = `http://127.0.0.1:${addr.port}/api/workflow/extract`

      const noCsrf = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Demo-Role': 'Marketing',
        },
        body: JSON.stringify({ request: 'AL RAI 1.8L bottle label' }),
      })
      assert.equal(noCsrf.status, 403)

      const adminRes = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Artflow': '1',
          'X-Demo-Role': 'Admin',
        },
        body: JSON.stringify({ request: 'AL RAI 1.8L bottle label' }),
      })
      assert.equal(adminRes.status, 403)

      const emptyRes = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Artflow': '1',
          'X-Demo-Role': 'Marketing',
        },
        body: JSON.stringify({ request: '   ' }),
      })
      assert.equal(emptyRes.status, 400)

      const okRes = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Artflow': '1',
          'X-Demo-Role': 'Marketing',
        },
        body: JSON.stringify({
          request: 'Urgent cromalin proof for AL RAI 1.8L label at Oryx Labels & Sleeves',
        }),
      })
      assert.equal(okRes.status, 200)
      const data = (await okRes.json()) as {
        extracted: { workflowType?: string; brand?: string; packSize?: string; priority?: string }
      }
      assert.equal(data.extracted.workflowType, 'cromalin')
      assert.equal(data.extracted.brand, 'AL RAI')
      assert.equal(data.extracted.packSize, '1.8 L')
      assert.equal(data.extracted.priority, 'Urgent')
    } finally {
      server.close()
    }
  })
})

it('uses the configured Daily Brief model and V4 settings for extraction', async () => {
  const previous = process.env.DEEPSEEK_BRIEF_MODEL
  process.env.DEEPSEEK_BRIEF_MODEL = 'deepseek-v4-flash'
  try {
    let sent
    const result = await extractWorkflowFromRequest('Zain oil', hints, {
      apiKey: 'mock',
      fetchImpl: async (_, init) => {
        sent = JSON.parse(String(init?.body))
        return Response.json({choices:[{message:{content:'{"brand":"Zain"}'}}]})
      },
    })
    assert.equal(result.source, 'deepseek')
    assert.equal(result.model, 'deepseek-v4-flash')
    assert.equal((sent as any).model, result.model)
    assert.deepEqual((sent as any).thinking, {type:'disabled'})
  } finally {
    if (previous === undefined) delete process.env.DEEPSEEK_BRIEF_MODEL
    else process.env.DEEPSEEK_BRIEF_MODEL = previous
  }
})

it('flags provider failures and unusable extraction without exposing request data', async () => {
  for (const [response, why] of [
    [new Response('private provider message', {status:429}), /rate limited/],
    [Response.json({choices:[{message:{content:'{}'}}]}), /no usable fields/],
    [Response.json({choices:[{finish_reason:'length'}]}), /truncated/],
  ] as const) {
    const result = await extractWorkflowFromRequest('Zain 5L', hints, {apiKey:'mock',fetchImpl:async()=>response})
    assert.equal(result.source,'fallback')
    assert.match(result.diagnostic!,why)
    assert.doesNotMatch(result.diagnostic!,/private|Zain|mock/)
  }
})
