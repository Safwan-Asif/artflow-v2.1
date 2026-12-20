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
const base = 'http://127.0.0.1:5298'
const password = randomUUID()
const env = {
  ...process.env,
  ADMIN_PASSWORD: randomUUID(),
  MARKETING_PASSWORD: password,
  ARTFLOW_DB: mkdtempSync(tmpdir() + '/artflow-test-') + '/test.sqlite',
  PORT: '5298',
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
  const time = (d) => '2025-11-' + d + 'T12:00:00'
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
  await button('New code').click()
  await page.locator('#nw-sku').fill('FGOFR077')
  await page.locator('.nw-drop input').setInputFiles(pdf)
  await page.getByRole('tab', { name: /Identify/ }).click()
  await page.locator('#nw-title').fill('Zain Sunflower Oil 5L')
  await page.locator('#nw-brand').fill('Zain')
  await page.getByRole('radio', { name: 'Artwork' }).click()
  await button('Continue →').click()
  await button('Historical').click()
  await page.locator('#nw-received').fill(time(20))
  await page.locator('#nw-review-time').fill(time(21))
  await page.locator('#nw-deadline').fill(time(25))
  for (const el of await page.locator('.nw-dept-grid button').all()) {
    if (
      ((await el.getAttribute('aria-pressed')) === 'true') !==
      (await el.innerText()).includes('Marketing')
    )
      await el.click()
  }
  const project = await save('Launch workflow')
  assert.equal(
    project.items[0].versions[0].gates[0].start,
    Date.parse(time(21) + '+03:00'),
  )
  await button('Approve Marketing').waitFor()
  await page.setViewportSize({ width: 375, height: 812 })
  await button('Approve Marketing').click()
  await input('reviewer').fill('Reviewer')
  await input('file').setInputFiles({ ...pdf, name: 'approval.pdf' })
  await input('response').fill(time(22))
  await input('reviewer').scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  await page.screenshot({ path: '/tmp/afapproval.png' })
  assert.ok(
    await page
      .locator('.decision-row')
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  )
  assert.equal(project.log.at(-1).at, Date.parse(time(21) + '+03:00'))
  const approved = await save('Confirm approval')
  const evidence = approved.items[0].versions[0].gates[0].evidence
  assert.equal(evidence.name, 'approval.pdf')
  assert.deepEqual(
    await (await page.request.get(base + '/api/files/' + evidence.id)).body(),
    pdf.buffer,
  )
  await input('signed').fill(time(23))
  await save('Record final sign-off')
  await button('Proceed to Digital Proof →').click()
  await input('supplier').fill('Panda Printing')
  await input('file').setInputFiles({ ...pdf, name: 'digital.pdf' })
  for (const [field, d] of Object.entries({
    communicated: 23,
    received: 24,
    review: 25,
    deadline: 29,
  }))
    await input(field).fill(time(d))
  const proof = await save('Start Digital Proof')
  assert.equal(proof.workflow.previousId, project.id)
  assert.equal(proof.sku, project.sku)
  assert.equal(proof.supplier, 'Panda Printing')
  await page.setViewportSize({ width: 1440, height: 900 })
  await button('Decline Marketing').click()
  await input('reviewer').fill('Marketing reviewer')
  await input('comment').fill('Correct the net weight')
  await input('response').fill(time(26))
  await input('sent').fill(time(26))
  await input('due').fill(time(27))
  const declined = await save('Confirm decline')
  assert.equal(declined.items[0].versions[0].correction.owner, 'Supplier')
  await input('artwork').fill(time(27))
  await input('review').fill(time(27))
  await input('due').fill(time(29))
  await input('file').setInputFiles(pdf)
  const revised = await save('Submit revision')
  assert.equal(revised.items[0].versions.length, 2)
  await button('Approve Marketing').waitFor()
  await button('← View previous approval').click()
  await page.getByText('approval.pdf', { exact: true }).first().waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Historical artwork, mobile approval, evidence, sign-off and linked digital proof passed',
  )
} finally {
  proc.kill()
  await browser.close()
}
