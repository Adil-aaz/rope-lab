import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
try {
  const viewport = { width: 1366, height: 768 }
  const page = await browser.newPage({ viewport })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.toString()))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.goto(pathToFileURL(resolve('dist/Rope-Lab-03E.html')).href + '?legacy')
  await page.selectOption('#scene', 'sag')
  await page.waitForSelector('#time[data-ticks]', { timeout: 5000 })
  const backend = await page.locator('#code').innerText()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'dist/preview.png' })
  const ticks = async () => Number(await page.locator('#time').getAttribute('data-ticks'))
  await page.click('#play')
  const paused = await ticks()
  await page.click('#step')
  assert.equal(await ticks(), paused + 1)
  await page.click('#reset')
  for (const id of ['A1', 'A2', 'A3', 'A4']) {
    await page.selectOption('#scene', id)
    if (id === 'A4') await page.check('#mid')
    await page.waitForTimeout(500)
    assert.ok((await ticks()) > 0)
    assert.doesNotMatch(await page.locator('#readings').innerText(), /NaN|Infinity/)
  }
  await page.selectOption('#scene', 'sag')
  await page.selectOption('#speed', '1')
  const results = []
  for (const method of ['PBD', 'XPBD', 'XPBD-block']) {
    await page.getByRole('button', { name: method, exact: true }).click()
    for (const n of [96, 192, 384]) {
      await page.getByRole('button', { name: String(n), exact: true }).click()
      await page.waitForTimeout(1000)
      const record = await page.evaluate(
        () =>
          new Promise((done) => {
            const samples = [],
              ticks = () => Number(document.getElementById('time').dataset.ticks)
            let first, start, prev
            function observe() {
              const now = performance.now()
              if (!first) {
                first = prev = now
                start = ticks()
              } else {
                samples.push(now - prev)
                prev = now
              }
              if (now - first < 3000) {
                requestAnimationFrame(observe)
                return
              }
              const seconds = (now - first) / 1000
              samples.sort((a, b) => a - b)
              done({
                seconds,
                frames: samples.length,
                fps: samples.length / seconds,
                p95: samples[Math.ceil(samples.length * 0.95) - 1],
                realtime: (ticks() - start) / 1920 / seconds,
              })
            }
            requestAnimationFrame(observe)
          }),
      )
      console.log(method, n, record)
      assert.ok(record.realtime > 0)
      results.push({ method, n, ...record })
    }
  }
  assert.deepEqual(errors, [])
  writeFileSync(
    'dist/browser-legacy.json',
    JSON.stringify({ browser: browser.version(), backend, viewport, results }, null, 2),
  )
} finally {
  await browser.close()
}
