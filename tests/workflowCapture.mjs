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
const base = 'http://127.0.0.1:5297'
const password = randomUUID()
const env = {
  ...process.env,
  ADMIN_PASSWORD: randomUUID(),
  MARKETING_PASSWORD: password,
  ARTFLOW_DB: mkdtempSync(tmpdir() + '/artflow-test-') + '/test.sqlite',
  PORT: '5297',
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
  const sampleProcurementRequest =
    'SKU Code: FGFCR013\nDescription: Zain Corn Oil 5L\nBrand: Zain\nCompany: QFI\nPack Size: 5L\nSupplier: Panda Printing\nWorkflow Type: Digital Proof\nSubmission Type: Revision\nRemarks: Revised nutritional declaration'
  await page.goto(base + '/new')
  await page.locator('#capture').fill(sampleProcurementRequest)
  const upload = page.locator('.nw-drop input')
  const pdf = {
    name: 'proof.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4'),
  }
  const audio = {
    name: 'notes.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('ID3'),
  }
  await page.setViewportSize({ width: 390, height: 844 })
  const checkWidth = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
  await checkWidth()
  await upload.setInputFiles({
    name: 'invalid.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('unsupported'),
  })
  await page.getByText(/Choose up to 10/).waitFor()
  await upload.setInputFiles([audio, pdf, audio])
  await page.getByRole('button', { name: 'Remove' }).last().click()
  await button('Extract details →').click()
  await checkWidth()
  assert.equal(await page.locator('#nw-title').inputValue(), 'Zain Corn Oil 5L')
  await button('Continue →').click()
  await checkWidth()
  await page
    .getByText(/notes.mp3.*proof.pdf/)
    .first()
    .waitFor()
  await button('← Back').click()
  await button('← Back').click()
  assert.equal(await page.getByRole('button', { name: 'Remove' }).count(), 2)
  await button('Extract details →').click()
  await button('Continue →').click()
  await page.setViewportSize({ width: 1440, height: 900 })
  const response = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/api/projects'),
  )
  await button('Launch workflow').click()
  const result = await response
  assert.ok(result.ok(), await result.text())
  const project = await result.json()
  const wf = project.workflow
  assert.equal(wf.workflowType, 'digital_proof')
  assert.equal(wf.proofSubtype, 'Revision')
  assert.equal(wf.additionalAttachments[0].name, pdf.name)
  for (const [id, file] of [
    [wf.attachmentId, audio],
    [wf.additionalAttachments[0].id, pdf],
  ]) {
    const saved = await page.request.get(base + '/api/files/' + id)
    assert.deepEqual(await saved.body(), file.buffer)
  }
  await page.goto(base + '/new')
  await page.locator('#capture').fill(sampleProcurementRequest)
  await button('Extract details →').click()
  await page
    .locator('.nw-history')
    .getByText(/Panda Printing/)
    .waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Workflow capture, launch, file retrieval and supplier history passed',
  )
} finally {
  proc.kill()
  await browser.close()
}
