// Run with the demo server on port 5173. Sample two frame intervals after
// each click. This is a comparative smoke test, not a measurement of INP.
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox'],
})
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    await page.goto('http://127.0.0.1:3000/?view=Board')
    await page.waitForSelector('.diagram')
    await page.waitForTimeout(1600)
    const samples = await page.evaluate(async () => {
      const frame = () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => resolve(performance.now())),
        )
      const timings = {}
      for (const [group, selector, sequence] of [
        ['mode', '.flow .tabs button', [1, 2, 3, 0]],
        ['category', '.categories button', [1, 2, 3, 0]],
        ['department', '.node.target', [0, 1, 2, 3]],
      ]) {
        timings[group] = []
        for (const index of sequence) {
          const start = await frame()
          document.querySelectorAll(selector)[index].click()
          await frame()
          timings[group].push(Math.round((await frame()) - start))
          await new Promise((resolve) => setTimeout(resolve, 220))
        }
      }
      return timings
    })
    const sorted = Object.values(samples)
      .flat()
      .sort((a, b) => a - b)
    const mid = sorted.length / 2
    console.log({
      width,
      samples,
      medianMs: (sorted[mid - 1] + sorted[mid]) / 2,
    })
    await page.close()
  }
} finally {
  await browser.close()
}
