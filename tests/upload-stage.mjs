import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { dateInput } from '../src/metrics.ts'
import { day } from '../src/domain.ts'
const pin = String(Math.floor(Math.random() * 9000) + 1000)
const base = 'http://127.0.0.1:5311'
const server = spawn(
  process.execPath,
  ['server/index.ts', '--dev', '--empty'],
  {
    env: {
      ...process.env,
      ARTFLOW_DATABASE_URL: '',
      ARTFLOW_DB: ':memory:',
      MARKETING_PIN: pin,
      ADMIN_PIN: pin,
      HOST: '127.0.0.1',
      PORT: '5311',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
)
let browser
try {
  await once(server.stdout, 'data')
  browser = await chromium.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox'],
  })
  const p = await browser.newPage({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  })
  p.setDefaultTimeout(90000)
  const errors = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  const post = async (path, data) => {
    const r = await p.request.post(base + '/api/' + path, {
      headers: { 'X-Artflow': '1' },
      data,
    })
    assert.ok(r.ok(), await r.text())
    return r.json()
  }
  await post('auth/login', { role: 'Marketing', pin })
  const when = (n) => dateInput(Date.now() - day * n)
  const init = await post('projects', {
    kind: 'create',
    fields: {
      productMode: 'pending',
      title: 'Zain Sunflower Oil 5L',
      brand: 'Zain',
      category: 'Labels',
      company: 'QFI',
      received: when(8),
      deadline: when(3),
    },
    owners: ['Quality', 'Marketing'],
    meta: {
      packSize: '5L',
      historical: true,
      workflowType: 'artwork',
      artworkSubtype: 'New',
      designFirst: true,
    },
  })
  assert.ok(init.productId)
  console.log('Pending SKU created')
  await p.goto(base, { waitUntil: 'domcontentloaded' })
  const card = p.locator('.card').filter({ hasText: 'Zain' }).first()
  await card.dblclick()
  const upload = p.getByRole('tab', { name: 'Upload', exact: true })
  await upload.waitFor()
  const panel = p.locator('.pd-wf-form')
  assert.equal(await panel.locator('.pd-dept-pick').count(), 0)
  const file = panel.locator('input[type=file]')
  const image = await p
    .evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 800
      canvas.height = 500
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffcc41'
      ctx.fillRect(0, 0, 800, 500)
      ctx.fillStyle = '#10442c'
      ctx.font = 'bold 120px sans-serif'
      ctx.fillText('Zain', 60, 205)
      ctx.font = '42px sans-serif'
      ctx.fillText('Sunflower Oil · 5 L', 60, 290)
      ctx.font = '22px sans-serif'
      ctx.fillText('SAMPLE ARTWORK', 60, 434)
      return canvas.toDataURL().split(',')[1]
    })
    .then((data) => Buffer.from(data, 'base64'))
  await file.setInputFiles({
    name: 'art.png',
    mimeType: 'image/png',
    buffer: image,
  })
  await panel.locator('.pd-dept-pick').first().waitFor()
  assert.equal(await panel.locator('.pd-dept-pick.is-selected').count(), 2)
  await panel.getByRole('button', { name: 'Arabic' }).click()
  for (const [field, days] of [
    ['artwork', 7],
    ['review', 6],
    ['due', 2],
  ])
    await panel.locator('[name=' + field + ']').fill(when(days))
  await p.locator('.pd-canvas img').waitFor()
  await p.getByRole('tab', { name: 'Timeline' }).click()
  await upload.click()
  await panel.evaluate((e) => (e.closest('.pd-panel-scroll').scrollTop = 0))
  await p.waitForTimeout(350)
  if (process.env.UPLOAD_SHOT)
    await p.screenshot({ path: process.env.UPLOAD_SHOT })
  await p.setViewportSize({ width: 390, height: 844 })
  await p.waitForTimeout(250)
  assert.ok(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  const response = p.waitForResponse(
    (r) => r.url().endsWith('/api/projects') && r.request().method() === 'POST',
  )
  await panel.getByRole('button', { name: /Start Review · 3/ }).click()
  const r = await response
  assert.ok(r.ok(), await r.text())
  const saved = await r.json()
  assert.equal(saved.productId, init.productId)
  assert.equal(saved.sku, '')
  const proof = saved.items[0].versions[0]
  assert.equal(proof.gates.length, 3)
  assert.ok(proof.file)
  assert.ok((await p.request.get(base + '/api/files/' + proof.file)).ok())
  await p.getByRole('tab', { name: 'Approvals', exact: true }).waitFor()
  assert.equal(await upload.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Historical upload, mobile review, persisted file and Approvals passed',
  )
} finally {
  await browser?.close()
  server.kill()
}
