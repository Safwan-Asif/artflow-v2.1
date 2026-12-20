import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1480, height: 1190 },
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(8000)
  await page.addInitScript(() => {
    sessionStorage.demoRole = 'Marketing'
    localStorage['sandbox-Marketing-Demo Marketing'] = 'Dark'
  })
  await page.goto(process.env.ARTFLOW_PREVIEW_URL || 'http://127.0.0.1:3000/')
  await page.waitForSelector('.daily h2')
  const capture = async (name, fullPage = false) => {
    await page.mouse.move(1, 1)
    await page.waitForTimeout(650)
    await page.screenshot({ path: '/tmp/signature-' + name + '.png', fullPage })
  }
  await page.waitForTimeout(1200)
  assert.match(
    await page.locator('.daily h2').innerText(),
    /Good (morning|afternoon|evening), Marketing/,
  )
  await capture('desktop')
  await page.locator('.target').filter({ hasText: 'Design' }).click()
  assert.equal(await page.locator('.bar[data-picked=true]').count(), 1)
  await capture('gold')
  await page.getByTitle('Reset flow and filters').click()
  await page
    .locator('.quick[aria-label="Actions for Corn Oil 1.8 L"]')
    .first()
    .click()
  await page.getByText('Inspect', { exact: true }).click()
  await page.locator('.drawer').waitFor()
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await capture('inspector')
  await page.getByRole('button', { name: 'Zoom', exact: true }).click()
  await page.getByLabel('Zoom level').press('ArrowRight')
  assert.equal(await page.getByLabel('Zoom level').inputValue(), '110')
  await page.keyboard.press('Escape')
  await page.locator('.proofViewer').waitFor({ state: 'hidden' })
  assert.ok(await page.locator('.drawer').isVisible())
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 1150 })
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await capture('mobile')
  await page.locator('.card').first().scrollIntoViewIfNeeded()
  await capture('cards')
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
