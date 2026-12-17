import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1100 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e)
  })
  page.setDefaultTimeout(4500)
  await page.goto(
    new URL(
      '/analytics',
      process.env.ARTFLOW_PREVIEW_URL || 'http://127.0.0.1:3000/',
    ).href,
  )
  const l = (s) => page.locator(s)
  const tab = (name) => l('.an-tabs').getByText(name, { exact: true }).click()
  await l('.an-map').waitFor()
  await page.screenshot({ path: '/tmp/an.png' })
  const quality = l('.an-pipe button').filter({ hasText: 'Quality' })
  await quality.hover()
  assert.equal(await l('.an-pipe .silk.golden').count(), 1)
  assert.equal(
    await l('.an-pipe .silk-light')
      .first()
      .evaluate((el) => getComputedStyle(el).display),
    'none',
  )
  await quality.click()
  await page.mouse.move(0, 0)
  assert.equal(await l('.an-pipe .silk.golden').count(), 1)
  await l('.an-filters button').click()
  const palette = page.getByLabel('Brand colors')
  const zain = l('.an-map button').filter({ hasText: 'Zain' })
  const color = () => zain.evaluate((el) => el.style.backgroundColor)
  const original = await color()
  await palette.selectOption('2')
  const jewel = await color()
  assert.notEqual(original, jewel)
  await tab('Portfolio')
  assert.equal(await color(), jewel)
  await zain.click()
  assert.equal(await color(), jewel)
  await zain.click()
  await l('.an-map button').filter({ hasText: 'Al Rai' }).click()
  assert.equal(
    await page.getByLabel('Brand', { exact: true }).inputValue(),
    'Al Rai',
  )
  await l('.an-table tbody button').first().click()
  await l('.an-profile').waitFor()
  await l('.an-table tbody button').first().click()
  await l('dialog.full').waitFor()
  await page.keyboard.press('Escape')
  await tab('Suppliers')
  assert.equal(
    await page.getByLabel('Brand', { exact: true }).inputValue(),
    'Al Rai',
  )
  await l('.an-filters button').click()
  for (const size of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width: size, height: 950 })
    for (const name of [
      'Overview',
      'Portfolio',
      'Workflows',
      'Departments',
      'Suppliers',
      'Rework',
      'SLA & Ageing',
    ]) {
      await tab(name)
      await l('.an-table tbody').waitFor()
      assert.ok(await l('.an-table tbody tr').count(), name)
      const width = await page.evaluate(
        () => document.documentElement.scrollWidth,
      )
      assert.ok(width <= size, name + ' ' + size + ' ' + width)
      if (name === 'Overview' && size === 390)
        await page.screenshot({ path: '/tmp/anmobile.png', fullPage: true })
    }
    console.log('Seven tabs passed at ' + size)
  }
  await tab('Overview')
  await page.getByLabel('Registration period').selectOption('custom')
  await page.getByLabel('From', { exact: true }).fill('2099-01-01')
  await l('.an-blank').waitFor()
  await l('.an-filters button').click()
  const dl = page.waitForEvent('download')
  await l('.an-title button').click()
  assert.match((await dl).suggestedFilename(), /Overview.csv/)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
