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
const base = 'http://127.0.0.1:5391'
const password = randomUUID()
const env = {
  ...process.env,
  ADMIN_PASSWORD: randomUUID(),
  MARKETING_PASSWORD: password,
  ARTFLOW_DB: mkdtempSync(tmpdir() + '/artflow-test-') + '/test.sqlite',
  PORT: '5391',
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
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      console.log(m.text().slice(0, 150))
  })
  page.on('pageerror', (e) => console.error(e.message))
  page.setDefaultTimeout(9000)
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.setContent(
    '<style>@page{size:400px 300px;margin:0}body{margin:0}div{background:#faa31a;color:#173b1d;display:grid;place-items:center;height:300px;font:700 36px sans-serif}</style><div>ZAIN • 5 L</div><div>SECOND PAGE</div>',
  )
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
  const image = await page.screenshot({
    clip: { x: 0, y: 0, width: 400, height: 300 },
  })
  const data = (type, buf) =>
    'data:' + type + ';base64,' + buf.toString('base64')
  const create = async (title, file, name, extra = []) => {
    const r = await page.request.post(base + '/api/projects', {
      headers: { 'X-Artflow': '1' },
      data: {
        kind: 'create',
        fields: {
          title,
          sku: title,
          brand: 'Zain',
          category: 'Labels',
          supplier: 'Test Printing',
        },
        meta: {
          workflowType: 'digital_proof',
          attachmentFileName: name,
          selectedReviewDepts: ['Marketing'],
        },
        file,
        additionalFiles: extra,
      },
    })
    assert.ok(r.ok(), await r.text())
    return await r.json()
  }
  await create('FGOFR077', data('application/pdf', pdf), 'Zain.pdf', [
    { name: 'label.png', data: data('image/png', image) },
  ])
  await create('Image', data('image/png', image), 'label.png')
  await page.goto(base)
  const card = page.locator('.card').filter({ hasText: 'FGOFR077' }).first()
  await card.scrollIntoViewIfNeeded()
  await page.waitForTimeout(2400)
  await card.scrollIntoViewIfNeeded()
  const thumb = card.locator('img')
  await thumb.waitFor()
  assert.equal(await thumb.evaluate((el) => el.naturalWidth), 400)
  assert.equal(await card.locator('.art-count').innerText(), '+1')
  await card.screenshot({ path: '/tmp/afcard.png' })
  await thumb.locator('..').locator('.art-open').click()
  const viewer = page.locator('.proofViewer')
  await viewer.waitFor()
  assert.equal(await page.locator('.drawer').count(), 0)
  await page.waitForFunction(
    () => document.querySelector('.proofViewer img')?.naturalWidth === 3200,
  )
  await viewer.getByLabel('Zoom level').press('ArrowRight')
  assert.equal(await viewer.getByLabel('Zoom level').inputValue(), '110')
  await page.keyboard.press('Escape')
  await card.locator('.identity').click()
  await page.locator('.drawer .art-open').click()
  await viewer.waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.drawer').waitFor()
  await page.keyboard.press('Escape')
  for (const path of ['activity', 'library']) {
    await page.setViewportSize({ width: 390, height: 840 })
    await page.goto(base + '/' + path)
    const preview = page
      .getByRole('button', { name: 'Preview FGOFR077', exact: true })
      .first()
    await preview.waitFor()
    await page.waitForTimeout(2200)
    await page.screenshot({ path: '/tmp/af' + path + '.png' })
    await preview.click()
    await viewer.waitFor()
    assert.equal(
      await viewer.evaluate((el) => el.getBoundingClientRect().width),
      390,
    )
    await viewer.getByRole('button', { name: 'Close' }).click()
    await page
      .getByRole('button', { name: 'Preview Image', exact: true })
      .first()
      .waitFor()
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
  }
  assert.deepEqual(errors, [])
  console.log('PDF, image, zoom, inspector and mobile previews passed')
} finally {
  proc.kill()
  await browser.close()
}
