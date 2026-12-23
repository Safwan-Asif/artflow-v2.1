import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
const pin=String(Math.floor(Math.random()*9000)+1000)
const server = spawn(process.execPath, ['server/index.ts', '--dev'], {
  env: { ...process.env, ADMIN_PIN:pin, MARKETING_PIN:pin, ARTFLOW_DB:':memory:', HOST: '127.0.0.1', PORT: '5237' },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  args: ['--no-sandbox', '--no-proxy-server'],
})
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(30000)
  const url = 'http://127.0.0.1:5237/library'
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 150))
  }
  const login=async role=>{
    const res=await p.request.post(new URL('/api/auth/login',url).href,{headers:{'X-Artflow':'1'},data:{role,pin}})
    assert.equal(res.status(),200)
  }
  await login('Admin')
  assert.equal((await p.request.get(new URL('/api/drafts',url).href)).status(),403)
  await p.goto(url)
  const first = (s) => p.locator(s).first()
  const btn = (name) => p.getByRole('button', { name, exact: true })
  await first('.lib-summary').waitFor({ timeout: 90000 })
  async function checkCascade() {
    const company = p.getByLabel('All companies')
    const brand = p.getByLabel('All brands')
    const category = p.getByLabel('All categories')
    await company.selectOption('QFI')
    assert.doesNotMatch(await brand.innerText(), /Harvest/)
    assert.doesNotMatch(await category.innerText(), /Flour/)
    await brand.selectOption('Zain')
    await category.selectOption('Edible Oil')
    await company.selectOption('QFM')
    assert.equal(await brand.inputValue(), '')
    assert.equal(await category.inputValue(), '')
    assert.doesNotMatch(await brand.innerText(), /Zain/)
    await brand.selectOption('Harvest')
    assert.match(await category.innerText(), /Grains/)
    assert.doesNotMatch(await category.innerText(), /Flour/)
    await btn('Reset').click()
  }
  await checkCascade()
  assert.equal(await btn('Register SKU').count(), 0)
  await first('.lib-summary').click()
  await first('.lib-ver-chip').click()
  await p.locator('dialog.drawer').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('a[href="/suppliers"]').click()
  await p.getByText('Supplier directory', { exact: true }).waitFor()
  assert.equal(await btn('Register Supplier').count(), 0)
  await checkCascade()
  await first('.lib-summary').click()
  await first('.lib-linked').waitFor()
  assert.equal(await p.locator('.lib-form').count(), 0)
  await login('Marketing')
  await p.goto(url)
  await btn('Register SKU').waitFor()
  await p.getByLabel('Search library').fill('FGFCR013')
  await first('.lib-summary').click()
  assert.equal(await p.locator('.lib-master-card').count(), 1)
  assert.equal(await p.locator('.lib-stages').count(), 0)
  await p.locator('.lib-ver-chip').filter({hasText: 'Current master'}).waitFor()
  const preview = async (name) => {
    if (!process.env.LIB_PREVIEW) return
    await p.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
      window.scrollTo(0, 0)
    })
    await p.waitForTimeout(400)
    await p.screenshot({ path: process.env.LIB_PREVIEW + '/' + name + '.png' })
  }
  await preview('Library-Products')
  await p.setViewportSize({ width: 390, height: 844 })
  const filters = p.locator('.lib-filter-toggle')
  await filters.click()
  await p.getByLabel('All companies').selectOption('QFI')
  await filters.click()
  assert.match(await filters.innerText(), /1/)
  await filters.click()
  await btn('Reset').click()
  await filters.click()
  await p.getByLabel('Search library').fill('FGFCR013')
  await first('.lib-summary').click()
  for (const width of [320, 375, 390, 430, 768]) {
    await p.setViewportSize({ width, height: 844 })
    await p.waitForTimeout(100)
    assert.ok(
      await p.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            '.lib-summary,.lib-tools,.lib-stages,.lib-linked,.lib-stages button > *',
          ),
        ].every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
      String(width),
    )
    if (width === 390) await preview('Phone-Products')
  }
  await p.setViewportSize({ width: 1440, height: 900 })
  await first('.lib-ver-chip').click()
  await p.locator('dialog.drawer').waitFor()
  await p.getByLabel('Proof version').selectOption({ index: 1 })
  await p.keyboard.press('Escape')
  await p.locator('a[href="/suppliers"]').click()
  await p.getByLabel('Search library').fill('FGFCR013')
  await first('.lib-summary').click()
  const line = p.locator('.lib-linked').filter({ hasText: 'FGFCR013' }).first()
  await line.getByRole('button', { name: /View timeline for/ }).click()
  assert.equal(await line.locator('.lib-stages button').count(), 4)
  await p.setViewportSize({ width: 390, height: 844 })
  assert.ok(await line.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await p.setViewportSize({ width: 1440, height: 900 })
  await line.locator('.lib-stages button').first().click()
  await p.locator('dialog.drawer').waitFor()
  await p.keyboard.press('Escape')
  await line.getByRole('button', { name: 'View product' }).click()
  await first('.lib-back').click()
  assert.equal(await p.getByLabel('Search library').inputValue(), 'FGFCR013')
  await p.locator('a[href="/suppliers"]').click()
  const eyg = p.locator('.lib-summary').filter({ hasText: 'EYG Printing' })
  for (const [code, count] of [['FGFCR013', 1], ['FGFCR014', 0]]) {
    await p.getByLabel('Search library').fill(code)
    assert.equal(await eyg.locator('.lib-pack-name').innerText(), '1 SKU')
    assert.equal(await eyg.locator('.lib-active-count').innerText(), count + ' active')
  }
  await p.getByLabel('Search library').fill('EYG Printing')
  await first('.lib-summary').click()
  await line.getByRole('button', { name: /View timeline for/ }).click()
  await preview('Library-Suppliers')
  for (const width of [320, 375, 390, 430, 768]) {
    await p.setViewportSize({ width, height: 844 })
    await p.waitForTimeout(100)
    assert.ok(
      await p.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            '.lib-summary,.lib-tools,.lib-stages,.lib-linked,.lib-stages button > *',
          ),
        ].every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
      String(width),
    )
    if (width === 390) await preview('Phone-Suppliers')
  }
  await p.setViewportSize({ width: 1440, height: 900 })
  await btn('Reset').click()
  await p.locator('a[href="/library"]').click()
  await btn('Register SKU').click()
  for (const [field, value] of Object.entries({
    sku: 'LIB001',
    company: 'QFI',
    brand: 'Zain',
    category: 'Oil',
    subcategory: 'Corn',
    pack: '1L',
    packaging: 'Bottle',
    title: 'Zain Corn Oil 1L',
  }))
    await p.locator('.lib-form [name=' + field + ']').fill(value)
  await p.locator('.lib-form select').selectOption('Panda Printing')
  await btn('Save SKU').click()
  await p.locator('.lib-summary').filter({ hasText: 'LIB001' }).waitFor()
  await p.locator('a[href="/suppliers"]').click()
  await btn('Register Supplier').click()
  await p.locator('.lib-form [name=name]').fill('Test Print')
  await btn('Save supplier').click()
  await p.locator('.lib-summary').filter({ hasText: 'Test Print' }).waitFor()
  await p.reload()
  await p.getByLabel('Search library').fill('LIB001')
  await first('.lib-summary').click()
  await p.locator('.lib-linked').filter({ hasText: 'LIB001' }).waitFor()
  await p.locator('a[href="/library"]').click()
  await p.getByLabel('Search library').fill('FGFCR013')
  await first('.lib-summary').click()
  for (const width of [1600, 1280, 1024, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 860 })
    for (const i of [1, 0]) {
      await p.locator(i ? 'a[href="/suppliers"]' : 'a[href="/library"]').click()
      await p.waitForTimeout(100)
      const overflow = await p.evaluate(() => [
        document.documentElement.scrollWidth - innerWidth,
        ...[
          ...document.querySelectorAll(
            '.lib-panel,.lib-current,.lib-ver-strip,.lib-tools,.lib-stages,.lib-summary',
          ),
        ].map((el) => el.scrollWidth - el.clientWidth),
      ])
      assert.ok(
        Math.max(...overflow) < 2,
        JSON.stringify({ width, i, overflow }),
      )
    }
  }
  await p.setViewportSize({ width: 1440, height: 900 })
  await p.getByLabel('Search library').fill('LIB001')
  await first('.lib-summary').click()
  assert.match(await first('.lib-summary').innerText(), /LIB001/)
  await p.evaluate(() =>
    localStorage.setItem(
      'artflow_new_workflow_draft_v2',
      JSON.stringify({ sku: 'UNRELATED' }),
    ),
  )
  await first('.lib-launch-inline').click()
  await p.waitForURL('**/new')
  await p.reload()
  await btn('Enter manually →').click()
  assert.equal(await p.locator('#nw-sku').inputValue(), 'LIB001')
  await p.locator('#nw-supplier').selectOption('Panda Printing')
  await btn('Continue →').click()
  await btn('Launch workflow').click()
  await p.locator('dialog.drawer').waitFor()
  await p.goto(url)
  await p.getByLabel('Search library').fill('LIB001')
  await first('.lib-summary').click()
  await first('.lib-ver-strip').getByText('Awaiting upload').waitFor()
  await p.locator('a[href="/suppliers"]').click()
  await p.getByLabel('Search library').fill('LIB001')
  await first('.lib-summary').click()
  const updated = p.locator('.lib-linked').filter({ hasText: 'LIB001' })
  await updated.getByRole('button', { name: /View timeline for/ }).click()
  assert.equal(
    await p.evaluate(
      () => JSON.parse(localStorage.artflow_new_workflow_draft_v2).sku,
    ),
    'UNRELATED',
  )
  await updated.locator('.lib-stages').getByText('Awaiting upload').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Library registration, roles, inspector, navigation, filters and responsive layouts passed',
  )
} finally {
  await browser.close()
  server.kill()
}
