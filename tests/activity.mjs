import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox', '--no-proxy-server'],
})
try {
  const p = await browser.newPage({
    viewport: { width: 1500, height: 1000 },
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  let stamp
  await p.route('**/api/projects', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    if (stamp)
      data.projects[0].log.push({
        at: stamp,
        recorded: stamp,
        operator: 'Test',
        label: 'Quality approved · Test',
      })
    await route.fulfill({ response, json: data })
  })
  await p.goto(
    new URL(
      '/activity',
      process.env.ARTFLOW_PREVIEW_URL || 'http://127.0.0.1:5201',
    ).href,
  )
  const first = (s) => p.locator(s).first()
  await first('.ac-task').waitFor()
  assert.equal(await p.locator('.ac-kpis button').count(), 5)
  await first('.ac-checks button').hover()
  await p.getByRole('tooltip').waitFor()
  await p.locator('.ac-queue button').filter({ hasText: 'Quality' }).click()
  assert.equal(
    await p.getByLabel('Department', { exact: true }).inputValue(),
    'Quality',
  )
  await p.locator('.ac-queue .ac-line button').click()
  await first('.ac-more').click()
  await p.getByText('View activity history', { exact: true }).click()
  await first('.ac-history').waitFor()
  await p.getByText('Clear all', { exact: true }).click()
  await p.locator('.ac-kpis button').last().click()
  await p
    .locator('.ac-tabs button[aria-pressed=true]')
    .filter({ hasText: 'Project Register' })
    .waitFor()
  await p.getByLabel('Next page').click()
  await p.locator('.ac-tabs button').first().click()
  await p.getByLabel('Sort projects').selectOption('Newest')
  await first('.ac-event').click()
  await p.locator('dialog').waitFor()
  await p.keyboard.press('Escape')
  await p.getByText('Mark all as read').click()
  assert.equal(await first('.ac-event').getAttribute('data-read'), 'true')
  await first('.ac-feed-list').evaluate((el) => (el.scrollTop = 170))
  await p.waitForTimeout(150)
  stamp = Date.now()
  await first('.ac-title button').click()
  await p.locator('.ac-new').waitFor()
  assert.equal(await first('.ac-feed-list').evaluate((el) => el.scrollTop), 170)
  await p.locator('.ac-new').click()
  assert.equal(await first('.ac-event').getAttribute('data-read'), 'false')
  assert.match(await first('.ac-event').innerText(), /QUALITY APPROVED – /)
  await p.getByTitle('More filters').click()
  await p.getByLabel('Brand', { exact: true }).selectOption({ index: 1 })
  for (const width of [1920, 1536, 1440, 1280, 1024, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 800 })
    await p.waitForTimeout(160)
    const dims = await p.evaluate(() => {
      const el = (s) => document.querySelector(s)
      const q = el('.ac-queue>div:last-child')
      return [
        document.documentElement.scrollWidth,
        el('.ac-list').scrollHeight - el('.ac-list').clientHeight,
        el('.ac-feed-list').getBoundingClientRect().height /
          el('.ac-event').getBoundingClientRect().height,
        q.scrollHeight - q.clientHeight,
        Math.abs(
          el('.ac-feed').getBoundingClientRect().bottom -
            el('.ac-main').getBoundingClientRect().bottom,
        ),
      ]
    })
    assert.ok(
      dims[0] <= width &&
        dims[1] <= 1 &&
        dims[2] >= 3.99 &&
        Math.abs(dims[2] - Math.round(dims[2])) < 0.01 &&
        dims[3] <= 1 &&
        (width < 1280 || dims[4] < 1),
      JSON.stringify({ width, dims }),
    )
  }
  assert.deepEqual(errors, [])
  console.log(
    'Activity filters, history, stream updates, reading position and responsive layouts passed',
  )
} finally {
  await browser.close()
}
