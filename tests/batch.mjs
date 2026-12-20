import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox', '--no-proxy-server'],
})
const base = 'http://127.0.0.1:5338'
const password = randomUUID()
const env = {
  ...process.env,
  ADMIN_PASSWORD: randomUUID(),
  MARKETING_PASSWORD: password,
  ARTFLOW_DB: mkdtempSync(tmpdir() + '/artflow-test-') + '/test.sqlite',
  PORT: '5338',
}
const start = async () => {
  const proc = spawn(process.execPath, ['server/index.ts'], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await once(proc.stdout, 'data')
  return proc
}
let proc = await start()
try {
  const errors = []
  const page = await browser.newPage({
    httpCredentials: { username: 'marketing', password },
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (e) => errors.push(e.stack))
  page.setDefaultTimeout(5000)
  const button = (name) =>
    page.getByRole('button', { name, exact: true }).first()
  const pdf = {
    name: 'artwork.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4'),
  }
  const post = async (data) =>
    page.request.post(base + '/api/projects', {
      headers: { 'X-Artflow': '1' },
      data,
    })
  const list = async () =>
    (await page.request.get(base + '/api/projects')).json()
  await page.goto(base + '/new')
  for (const [sku, pack] of [
    ['ZAIN123', '3L'],
    ['ZAIN555', '5L'],
  ]) {
    const res = await post({
      kind: 'register',
      fields: {
        kind: 'product',
        sku,
        pack,
        title: 'Zain Sunflower Oil ' + pack,
        brand: 'Zain',
        company: 'QFI',
        category: 'Oil',
        subcategory: 'Sunflower',
      },
    })
    assert.ok(res.ok(), await res.text())
  }
  await page.reload()
  await page
    .locator('#capture')
    .fill('Artwork approval for ZAIN123 and ZAIN555\nSupplier: Panda Printing')
  await page
    .locator('.nw-drop input')
    .setInputFiles(
      ['ZAIN555.pdf', 'ZAIN123.pdf'].map((name) => ({ ...pdf, name })),
    )
  await button('Extract details →').click()
  await page.locator('.bt-row').first().waitFor()
  assert.equal(await page.locator('.bt-row').count(), 2)
  await page.screenshot({ path: '/tmp/batchdesk.png' })
  await button('Save a copy').click()
  await page.getByText(/Copy saved/).waitFor()
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await button('Marketing drafts').click()
  await button('Choose').click()
  await button('Resume').click()
  await button('Resume batch →').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.bt-line').first().click()
  await button('Duplicate').click()
  assert.ok(await button('Review batch →').isDisabled())
  await button('Remove').click()
  await page.screenshot({ path: '/tmp/batchmobile.png', fullPage: true })
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  await button('Review batch →').click()
  await page.locator('.bt-bottom input').check()
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/projects') && r.request().method() === 'POST',
  )
  await button('Launch 2 workflows').click()
  const result = await response
  assert.ok(result.ok(), await result.text())
  const payload = result.request().postDataJSON()
  const { projects } = await list()
  assert.equal(projects.length, 2)
  assert.equal(new Set(projects.map((p) => p.id)).size, 2)
  assert.equal(new Set(projects.map((p) => p.workflow.batchId)).size, 1)
  for (const p of projects)
    assert.equal(p.workflow.attachmentFileName, p.sku + '.pdf')
  assert.ok((await post(payload)).ok())
  assert.equal((await list()).projects.length, 2)
  delete payload.draftId
  payload.batch.id = 'BAT-1111111111111111'
  for (const row of payload.batch.rows) {
    delete row.productId
    Object.assign(row.fields, {
      sku: '',
      productMode: 'pending',
      title: 'Example ' + row.fields.title,
    })
  }
  payload.batch.rows[1].file = 'invalid'
  assert.equal((await post(payload)).status(), 400)
  const after = await list()
  assert.equal(after.projects.length, 2)
  assert.equal(after.library.filter((p) => p.kind === 'product').length, 2)
  payload.batch.rows[1].file = payload.batch.rows[0].file
  assert.ok((await post(payload)).ok())
  assert.equal((await list()).projects.length, 4)
  assert.deepEqual(errors, [])
  console.log(
    'Batch detection, file mapping, draft, mobile, atomic rollback and retry passed',
  )
} finally {
  proc.kill()
  await browser.close()
}
