import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
try {
  const errors = []
  for (const [width, height] of [
    [1586, 992],
    [1440, 900],
    [1366, 768],
    [1280, 800],
    [1920, 1080],
    [820, 1024],
    [390, 844],
    [320, 680],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } })
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(process.env.ARTFLOW_PREVIEW_URL || 'http://127.0.0.1:3000/')
    await page.waitForSelector('.diagram')
    await page.waitForTimeout(1600)
    const check = async () => {
      const geometry = await page.evaluate(() => {
        const bounds = (sel) =>
          [...document.querySelectorAll(sel)].map((n) =>
            n.getBoundingClientRect(),
          )
        const overlap = (sel) =>
          bounds(sel).some((r, i, rows) => i > 0 && r.top < rows[i - 1].bottom)
        return {
          width: document.body.scrollWidth,
          overlap: overlap('.source') || overlap('.target'),
          nodesClipped: [...document.querySelectorAll('.node')].some(
            (n) =>
              n.scrollWidth > n.clientWidth + 1 ||
              n.scrollHeight > n.clientHeight + 1,
          ),
          side: bounds('.drawer').length,
        }
      })
      if (geometry.nodesClipped)
        console.log(
          await page
            .locator('.node')
            .evaluateAll((ns) =>
              ns.map((n) => [
                n.innerText,
                n.scrollWidth,
                n.clientWidth,
                n.scrollHeight,
                n.clientHeight,
              ]),
            ),
        )
      assert.equal(geometry.width, width)
      assert.equal(geometry.overlap, false, 'Sankey labels overlap at ' + width)
      assert.equal(
        geometry.nodesClipped,
        false,
        'Sankey labels clipped at ' + width,
      )
      return geometry
    }
    const result = await check()
    assert.equal(result.side, width >= 1260 ? 1 : 0)
    await page.screenshot({ path: '/tmp/emerald' + width + '.png' })
    if (width === 1586) {
      await page
        .locator('.flow')
        .screenshot({ path: '/tmp/emerald-sankey.png' })
      const ribbons = page.locator('.ribbon-hit')
      const workloadCount = await ribbons.count()
      assert.ok(workloadCount > 0)
      assert.equal(await page.locator('.silk').count(), workloadCount)
      await page.getByRole('button', { name: 'Overdue', exact: true }).click()
      const lateCount = await ribbons.count()
      assert.ok(lateCount > 0 && lateCount < workloadCount)
      await page.getByRole('button', { name: 'Workload', exact: true }).click()
      assert.equal(await ribbons.count(), workloadCount)
      await page.keyboard.press('Escape')
      await page.locator('.drawer').waitFor({ state: 'hidden' })
      await page.waitForTimeout(400)
      await page.locator('.card').nth(2).click()
      await page.locator('.drawer').waitFor()
      await page.getByRole('button', { name: 'Expand inspector' }).click()
      await page.locator('.journey').waitFor()
      await page.waitForTimeout(400)
      await page.screenshot({ path: '/tmp/emerald-xray.png' })
      await page.keyboard.press('Escape')
      const ribbon = page.locator(
        '.ribbon-hit[aria-label^="Labels to Quality"]',
      )
      // The centre of the bounding box sits outside this curved path.
      // Click the middle of the actual gold band near its destination.
      await ribbon.scrollIntoViewIfNeeded()
      const point = await ribbon.evaluate((path) => {
        const ys = Array.from({ length: 256 }, (_, y) => y).filter((y) =>
          path.isPointInFill(new DOMPoint(810, y)),
        )
        if (!ys.length) throw Error('Missing ribbon cross-section')
        const screen = new DOMPoint(
          810,
          ys[Math.floor(ys.length / 2)],
        ).matrixTransform(path.getScreenCTM())
        return { x: screen.x, y: screen.y }
      })
      await page.mouse.move(point.x, point.y)
      await page
        .getByRole('tooltip')
        .filter({ hasText: 'Labels → Quality' })
        .waitFor()
      await page.mouse.click(point.x, point.y)
      assert.equal(
        new URL(page.url()).searchParams.get('department'),
        'Quality',
      )
      assert.equal(new URL(page.url()).searchParams.get('category'), 'Labels')
      assert.ok((await page.locator('.card').count()) > 0)
      await page.getByText('Clear all').click()
      await page.locator('.filter-button').click()
      await page.getByLabel('Filter by stage').selectOption('Rework')
      assert.equal(
        await page.locator('.columns section:not(:nth-child(3)) .card').count(),
        0,
      )
      await page.getByText('Clear all').click()
      await page.locator('.categories button').nth(1).click()
      await page.getByRole('button', { name: 'List', exact: true }).click()
      await page.locator('.list .card').first().waitFor()
    }
    await page.locator('.tabs[data-group=flow] button').nth(2).click()
    await page.waitForTimeout(500)
    await page.mouse.move(1, 1)
    await check()
    console.log(width, 'layout, navigation and action-hours passed')
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
