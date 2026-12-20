import { burn } from '@kenjiuno/msgreader/lib/Burner.js'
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
const base = 'http://127.0.0.1:5327'
const password = randomUUID()
const env = {
  ...process.env,
  ADMIN_PASSWORD: randomUUID(),
  MARKETING_PASSWORD: password,
  ARTFLOW_DB: mkdtempSync(tmpdir() + '/artflow-test-') + '/test.sqlite',
  PORT: '5327',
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
  const input = (key) => page.locator('[name="' + key + '"]').first()

  const save = async (name) => {
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' && r.url().endsWith('/api/projects'),
    )
    await button(name).click()
    const r = await response
    assert.ok(r.ok(), await r.text())
    const result = await r.json()
    await page.waitForTimeout(350)
    return result
  }
  page.on('pageerror', (err) => console.error(err.message))
  await page.goto(base + '/new')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(2200)
  await page.screenshot({ path: '/tmp/phase-first.png' })
  await button('Code pending').click()
  await page.waitForTimeout(2300)
  const width = async (name) => {
    await page.screenshot({ path: '/tmp/phase-' + name + '.png' })
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
  }
  await width('capture')
  const subject = Uint8Array.from(Buffer.from('Outlook test', 'utf16le'))
  const message = burn([
    { type: 5, name: 'Root Entry', children: [1, 2], length: 0 },
    {
      type: 2,
      name: '__properties_version1.0',
      length: 32,
      binaryProvider: () => Buffer.alloc(32),
    },
    {
      type: 2,
      name: '__substg1.0_0037001F',
      length: subject.length,
      binaryProvider: () => subject,
    },
  ])
  await page
    .locator('.nw-drop input')
    .setInputFiles({
      name: 'outlook.msg',
      mimeType: 'application/vnd.ms-outlook',
      buffer: Buffer.from(message),
    })
  await page
    .waitForFunction(() =>
      document.querySelector('#capture')?.value.includes('Outlook test'),
    )
    .catch(async (e) => {
      console.log(await page.locator('body').innerText())
      throw e
    })
  await page.locator('#capture').fill('')
  await page
    .locator('.nw-drop input')
    .setInputFiles({
      name: 'request.eml',
      mimeType: 'message/rfc822',
      buffer: Buffer.from(
        'Subject: Oil request\r\nContent-Type: text/plain\r\n\r\nBrand: Zain\r\nCompany: QFI\r\nPack Size: 3L\r\nDescription: Zain Sunflower Oil\r\nWorkflow Type: Artwork',
      ),
    })
  await page.waitForFunction(() =>
    document.querySelector('#capture')?.value.includes('Oil request'),
  )
  await page.locator('.nw-drop input').setInputFiles(pdf)
  await button('Extract details →').click()
  await page.locator('#nw-title').fill('Zain Sunflower Oil')
  await page.locator('#nw-company').fill('QFI')
  await page.locator('#nw-pack').fill('3L')
  await page.locator('#nw-brand').fill('Zain')
  await page.locator('#nw-variant').fill('Original')
  await width('identify')
  await button('Save a copy').click()
  await page.getByText(/Copy saved for Marketing/).waitFor()
  await page.evaluate(() => localStorage.clear())
  await page.goto(base + '/new')
  await button('Marketing drafts').click()
  await button('Choose').click()
  await button('Resume').click()
  await page.getByRole('tab', { name: 'Identify', exact: false }).click()
  assert.equal(await page.locator('#nw-variant').inputValue(), 'Original')
  await button('Continue →').click()
  await page.locator('.wf-reviewers summary').click()
  await page.locator('.wf-reviewers input').first().fill('Assigned reviewer')
  await width('review')
  const p = await save('Launch workflow')
  assert.ok(
    Object.values(p.workflow.assignedApprovers).some(
      (a) => a.userName === 'Assigned reviewer',
    ),
  )
  assert.ok(p.productId && !p.sku && p.workflow.attachmentId)
  assert.equal(
    (await (await page.request.get(base + '/api/drafts')).json()).length,
    0,
  )
  await button('+ Assign item code').waitFor()
  await width('inspector')
  await page.goto(base + '/library')
  await page.locator('.lib-summary').first().click()
  await button('+ Assign item code').click()
  await input('sku').fill('0000123')
  await width('library')
  await button('Save item code').click()
  await page.getByText('0000123', { exact: true }).first().waitFor()
  const data = await (await page.request.get(base + '/api/projects')).json()
  assert.equal(data.projects[0].productId, p.productId)
  assert.equal(data.projects[0].sku, '0000123')
  assert.equal(data.library.filter((r) => r.kind === 'product').length, 1)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(base + '/new')
  await page.locator('#nw-sku').fill('0000123')
  await page.getByRole('tab', { name: /Identify/ }).click()
  await button('Continue →').click()
  await page.waitForTimeout(2100)
  await width('desktop')
  assert.ok(await button('Launch workflow').isDisabled())
  await page.locator('.wf-warning input').check()
  assert.ok(await button('Launch workflow').isEnabled())
  assert.deepEqual(errors, [])
  console.log(
    'Mobile email intake, shared draft, pending launch, code assignment and duplicate warning passed',
  )
} finally {
  proc.kill()
  await browser.close()
}
