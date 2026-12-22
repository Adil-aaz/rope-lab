import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
try {
  const viewport = { width: 1366, height: 768 },
    page = await browser.newPage({ viewport })
  const logs = [],
    errors = []
  page.on('pageerror', (e) => errors.push(e.toString()))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.goto(pathToFileURL(resolve('dist/Rope-Lab-03E.html')).href + '?legacy')
  await page.waitForSelector('#time[data-ticks]')
  await page.selectOption('#scene', 'loop')
  const ticks = async () => Number(await page.locator('#time').getAttribute('data-ticks'))
  const backend = await page.locator('#code').innerText()
  await page.waitForFunction(() => Number(document.querySelector('#time').dataset.ticks) > 210)
  await page.click('#play')
  const paused = await ticks()
  await page.click('#step')
  assert.equal(await ticks(), paused + 1)
  await page.screenshot({ path: 'dist/loop.png' })
  for (const id of ['normals', 'showContacts']) {
    await page.uncheck('#' + id)
    await page.waitForTimeout(100)
    const off = await page.locator('#view canvas').screenshot()
    await page.check('#' + id)
    await page.waitForTimeout(100)
    assert.ok(!off.equals(await page.locator('#view canvas').screenshot()))
  }
  await page.click('#reset')
  assert.ok((await ticks()) < paused)
  for (const scene of ['loop', 'cross', 'parallel', 'slide', 'many']) {
    await page.selectOption('#scene', scene)
    await page.selectOption('#speed', '1')
    for (const n of [96, 192, 384]) {
      const start = performance.now()
      await page.getByRole('button', { name: String(n), exact: true }).click()
      await page.waitForFunction(() => document.querySelector('#status').innerText === 'Пауза', null, {
        timeout: 30000,
      })
      const elapsedMs = performance.now() - start
      const panel = await page.locator('#readings').innerText()
      assert.equal(await ticks(), 768)
      assert.doesNotMatch(panel, /NaN|Infinity/)
      assert.match(panel, /Пары · обе точки внутри\s+[1-9]/)
      logs.push({ scene, n, elapsedMs, panel })
      if (n === 96) await page.screenshot({ path: 'dist/scene-' + scene + '.png' })
    }
  }
  await page.selectOption('#scene', 'slide')
  await page.selectOption('#friction', '0,0')
  await page.selectOption('#speed', '1')
  await page.waitForFunction(() => document.querySelector('#status').innerText === 'Пауза')
  assert.equal(await ticks(), 768)
  assert.match(await page.locator('#readings').innerText(), /Потери трения\s+0,0000/)
  assert.deepEqual(errors, [])
  writeFileSync(
    'dist/browser-02c.json',
    JSON.stringify({ version: browser.version(), backend, viewport, logs, errors }, null, 2) + '\n',
  )
  console.log('Self-contact browser checks passed', logs.length, backend)
} finally {
  await browser.close()
}
