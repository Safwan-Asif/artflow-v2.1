import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text())
  })
  await page.goto(process.env.ARTFLOW_PREVIEW_URL || 'http://127.0.0.1:3000/')
  await page.waitForSelector('.diagram', { timeout: 12000 })
  await page.waitForTimeout(1500)
  // Check the entire workspace without a selected project. The wide
  // demo's split view is covered separately in emerald.mjs.
  if (await page.locator('.drawer').count()) await page.keyboard.press('Escape')
  for (const [width, height] of [
    [1440, 900],
    [1920, 1080],
    [1366, 768],
    [820, 1024],
    [390, 844],
    [320, 600],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(450)
    await page.screenshot({
      path: '/tmp/art-' + width + '.png',
      fullPage: width < 1000,
    })
    console.log(
      width,
      await page.evaluate(() => [
        document.body.scrollWidth,
        document.querySelector('.card').getBoundingClientRect().top,
      ]),
    )
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.card').first().click()
  await page.locator('.drawer').waitFor()
  await page.waitForTimeout(400)
  await page.screenshot({ path: '/tmp/art-drawer.png' })
  await page.getByText('Open full project').click()
  await page.locator('.journey').scrollIntoViewIfNeeded()
  await page.screenshot({ path: '/tmp/art-mobile-ray.png' })
  assert.ok(
    await page
      .locator('dialog')
      .evaluate((d) => d.scrollWidth === d.clientWidth),
  )
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.locator('aside button[aria-label=Appearance]').click()
  await page.getByText('Light', { exact: true }).click()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  await page.screenshot({ path: '/tmp/art-light.png' })
  await page.locator('.card').nth(2).dblclick()
  await page.locator('dialog.full').waitFor()
  await page.waitForTimeout(350)
  await page.screenshot({ path: '/tmp/art-xray.png' })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
