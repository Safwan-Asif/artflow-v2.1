import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
const base = 'http://127.0.0.1:5289'
const password = randomUUID()
const env = {
  ...process.env,
  ADMIN_PASSWORD: randomUUID(),
  MARKETING_PASSWORD: password,
  ARTFLOW_DB: mkdtempSync(tmpdir() + '/artflow-test-') + '/test.sqlite',
  PORT: '5289',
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
  const field = (name) => page.locator('form [name="' + name + '"]')
  const submit = async () => {
    const done = page.waitForResponse((r) => r.request().method() === 'POST')
    await page.locator('form button.primary').click()
    const response = await done.catch(async (err) => {
      console.log(await page.locator('form').innerText(), errors)
      throw err
    })
    assert.equal(response.ok(), true, await response.text())
    await page.waitForTimeout(200)
  }
  await page.goto(base)
  await page.getByText('No active projects in this view.').waitFor()
  assert.equal(await page.locator('.card').count(), 0)
  assert.equal(await page.locator('dialog').count(), 0)
  assert.equal(
    await button('Toggle navigation').getAttribute('aria-expanded'),
    'false',
  )
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  console.log('Empty data, default layout and Marketing appearance passed')
  await button('Create project').click()
  const next = page.locator('.ios-sheet .ios-cta')
  await page
    .locator('.ios-choice strong')
    .getByText('Artwork', { exact: true })
    .click()
  await next.click()
  await page
    .getByPlaceholder('e.g. AL RAI CANOLA OIL 6 X 1.8 L')
    .fill('UI test project')
  await page.getByPlaceholder('e.g. FGOFR118').fill('SKU100')
  await next.click()
  await next.click()
  await next.click()
  const brief = await page.screenshot({
    clip: { x: 0, y: 0, width: 4, height: 4 },
  })
  await page.locator('.ios-sheet input[type=file]').setInputFiles({
    name: 'brief.png',
    mimeType: 'image/png',
    buffer: brief,
  })
  const creation = page.waitForResponse((r) => r.request().method() === 'POST')
  await next.click()
  const result = await creation
  assert.ok(result.ok(), await result.text())
  const upload = async () => {
    await field('proof').fill('Digital proof')
    await field('file').setInputFiles({
      name: 'check.png',
      mimeType: 'image/png',
      buffer: await page.screenshot({
        clip: { x: 0, y: 0, width: 4, height: 4 },
      }),
    })
    for (const o of ['Quality', 'Arabic'])
      await page.locator('input[value="' + o + '"]').check()
    await submit()
  }
  await upload()
  await page.locator('.node.source b').getByText('2', { exact: true }).waitFor()
  await field('reviewer').fill('QA')
  await field('status').selectOption('Rejected')
  await field('comment').fill('Update ingredients')
  await submit()
  await page.locator('.node.target').filter({ hasText: 'Supplier' }).waitFor()
  await upload()
  for (const reviewer of ['QA', 'Translator']) {
    await field('reviewer').fill(reviewer)
    await submit()
  }
  await submit()
  await submit()
  await page.locator('.callout').filter({ hasText: 'Closed' }).waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await page.locator('.palette input').fill('SKU100')
  await page.keyboard.press('Enter')
  await page
    .getByText('Project X-Ray')
    .waitFor()
    .catch(async (err) => {
      console.log(await page.locator('body').innerText(), errors)
      throw err
    })
  await page
    .getByText(/Update ingredients/)
    .first()
    .waitFor()
  await button('Zoom').click()
  await page.locator('.proofCanvas img').first().waitFor()
  assert.equal(await page.locator('.proofCanvas img').count(), 1)
  await page.keyboard.press('Escape')
  await page.getByLabel('Proof version').selectOption('0')
  await page.locator('.journey').getByText('Supplier correction').waitFor()
  await page.keyboard.press('Escape')
  console.log(
    'Creation, uploads, rejection, approvals, closure, search and X-Ray passed',
  )
  proc.kill()
  await once(proc, 'exit')
  proc = await start()
  const admin = await browser.newPage({
    httpCredentials: { username: 'admin', password: env.ADMIN_PASSWORD },
    reducedMotion: 'reduce',
  })
  admin.setDefaultTimeout(5000)
  await admin.goto(base + '/?stage=Closed')
  const card = admin.locator('.card').first()
  await card.click()
  await admin.locator('dialog.drawer').waitFor()
  const briefLink = admin.getByRole('link', { name: 'brief.png' })
  await briefLink.waitFor()
  const saved = await admin.request.get(
    new URL(await briefLink.getAttribute('href'), base).href,
  )
  assert.equal(saved.status(), 200)
  assert.deepEqual(await saved.body(), brief)
  console.log('Original workflow attachment survived revisions and restart')
  assert.equal(await admin.locator('form').count(), 0)
  await admin.keyboard.press('Escape')
  await card.dblclick()
  await admin.locator('dialog.full').waitFor()
  assert.equal(await admin.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal((await fetch(base + '/api/projects')).status, 401)
  assert.equal(
    (
      await fetch(base + '/api/projects', {
        method: 'POST',
        headers: {
          Authorization:
            'Basic ' +
            Buffer.from('admin:' + env.ADMIN_PASSWORD).toString('base64'),
          'X-Artflow': '1',
          'X-Demo-Role': 'Marketing',
        },
      })
    ).status,
    403,
  )
  console.log(
    'Restart, inspector, double click, Admin read-only and unauthenticated access passed',
  )
  const demo = await browser.newPage({ reducedMotion: 'reduce' })
  demo.setDefaultTimeout(5000)
  await demo.goto(process.env.ARTFLOW_PREVIEW_URL || 'http://127.0.0.1:3000/')
  await demo.locator('.categories button').filter({ hasText: 'Labels' }).click()
  assert.equal(await demo.locator('.node.source').count(), 1)
  await demo.locator('.node.target').filter({ hasText: 'Quality' }).click()
  assert.match(demo.url(), /department=Quality/)
  assert.match(demo.url(), /category=Labels/)
  await demo.reload()
  await demo.locator('.chips').waitFor()
  assert.ok((await demo.locator('.card').count()) > 0)
  await demo.getByText('Clear all').click()
  await demo.getByText('Ageing', { exact: true }).click()
  await demo.locator('.plot rect:not([height="0"])').first().waitFor()
  await demo.locator('.tabs button').filter({ hasText: 'Waiting Time' }).click()
  await demo.locator('.node.hours').first().waitFor()
  await demo.locator('aside button[aria-label=Appearance]').click()
  await demo.getByText('Light', { exact: true }).click()
  await demo.reload()
  await demo.locator('.diagram').waitFor()
  assert.equal(await demo.locator('html').getAttribute('data-theme'), 'light')
  assert.deepEqual(errors, [])
  console.log(
    'Category, department, URL persistence, ageing, waiting and theme passed',
  )
} finally {
  proc.kill()
  await browser.close()
}
