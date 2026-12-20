import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1080 },
  })
  page.setDefaultTimeout(6000)
  await page.addInitScript(() => {
    sessionStorage.demoRole = 'Marketing'
    localStorage['sandbox-Marketing-Demo Marketing'] = 'Dark'
  })
  await page.goto(process.env.ARTFLOW_PREVIEW_URL || 'http://127.0.0.1:3000/')
  await page.locator('.diagram').waitFor()
  await page.waitForTimeout(1800)
  const brief = page.locator('.daily')
  const original = await brief.innerText()
  assert.match(original, /\d+%/)
  assert.equal(await brief.locator('button').count(), 0)
  const capture = async (name) =>
    page.screenshot({ path: '/tmp/artflow22-' + name + '.png' })
  await capture('dashboard')
  const verifyGold = async (department) => {
    await page.mouse.move(0, 0)
    const selected = page.locator('.target.lead')
    assert.equal(await selected.count(), 1)
    assert.ok((await selected.innerText()).includes(department))
    const ribbons = await page.locator('.ribbon-hit').evaluateAll((paths) =>
      paths.map((path) => ({
        label: path.getAttribute('aria-label'),
        gold: !!path.parentElement.querySelector('.silk.golden'),
      })),
    )
    assert.ok(ribbons.some((r) => r.gold))
    for (const r of ribbons)
      assert.equal(r.gold, r.label.includes(' to ' + department + ' ·'))
  }
  await page.locator('.node.target').filter({ hasText: 'Design' }).click()
  await verifyGold('Design')
  await page.waitForTimeout(800)
  assert.equal(await page.evaluate(() => window.scrollY), 0)
  assert.equal(await page.locator('.flow h2').count(), 0)
  await page.locator('.flow').screenshot({ path: '/tmp/artflow22-gold.png' })
  await page.locator('.node.target').filter({ hasText: 'Production' }).click()
  await verifyGold('Production')
  await page.getByTitle('Reset flow and filters').click()
  assert.equal(await page.locator('.lead,.golden').count(), 0)
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.getByRole('button', { name: 'Rework', exact: true }).click()
  await page.waitForTimeout(1000)
  await capture('rework')
  await page.locator('.flow .target').filter({ hasText: 'Quality' }).click()
  assert.ok((await page.locator('.card').count()) > 0)
  assert.match(page.url(), /health=Rework/)
  await verifyGold('Quality')
  assert.equal(await brief.innerText(), original)
  await page.getByTitle('Reset flow and filters').click()
  await page.getByTitle('Toggle full screen').click()
  await page.waitForFunction(() => !!document.fullscreenElement)
  await page.locator('.flow .target').first().click()
  assert.ok(await page.evaluate(() => !!document.fullscreenElement))
  await page.getByTitle('Toggle full screen').click()
  await page.waitForFunction(() => !document.fullscreenElement)
  await page.locator('.track .soon').first().click()
  assert.match(page.url(), /health=Due\+soon/)
  assert.ok((await page.locator('.card').count()) > 0)
  await page.getByText('Clear all').click()
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 1120 })
    await page.waitForTimeout(650)
    await capture('mobile' + width)
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width)
  }
} finally {
  await browser.close()
}
