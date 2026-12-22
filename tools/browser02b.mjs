import { chromium } from 'playwright-core'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
try {
  const viewport = { width: 1366, height: 768 }
  const page = await browser.newPage({ viewport })
  const logs = [],
    errors = []
  page.on('pageerror', (e) => errors.push(e.toString()))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.goto(pathToFileURL(resolve('dist/Rope-Lab-03E.html')).href + '?legacy')
  await page.waitForSelector('#time[data-ticks]', { timeout: 5000 })
  const ticks = async () => Number(await page.locator('#time').getAttribute('data-ticks'))
  for (const scene of ['wrap', 'floor', 'box']) {
    await page.selectOption('#scene', scene)
    await page.getByRole('button', { name: '96', exact: true }).click()
    await page.waitForTimeout(1200)
    await page.click('#play')
    await page.waitForTimeout(80)
    const paused = await ticks()
    await page.click('#step')
    assert.equal(await ticks(), paused + 1)
    await page.screenshot({ path: 'dist/' + scene + '.png' })
    await page.selectOption('#speed', '1')
    for (const n of [96, 192, 384]) {
      await page.getByRole('button', { name: String(n), exact: true }).click()
      await page.waitForFunction(() => document.querySelector('#status').innerText === 'Пауза', null, {
        timeout: 20000,
      })
      const end = await ticks()
      const panel = await page.locator('#readings').innerText()
      assert.equal(end, 3840)
      assert.doesNotMatch(panel, /NaN|Infinity/)
      logs.push({ scene, n, end, panel })
    }
  }
  await page.selectOption('#scene', 'wrap')
  await page.selectOption('#surfacePreset', '0,0')
  await page.selectOption('#speed', '1')
  await page.waitForFunction(() => document.querySelector('#status').innerText === 'Пауза')
  assert.equal(await ticks(), 1344)
  await page.click('#reset')
  assert.ok((await ticks()) < 1344)
  await page.selectOption('#scene', 'A1')
  await page.waitForSelector('#method')
  await page.getByRole('button', { name: 'PBD', exact: true }).click()
  await page.waitForTimeout(300)
  assert.ok((await ticks()) > 0)
  assert.deepEqual(errors, [])
  writeFileSync(
    'dist/browser-02b.json',
    JSON.stringify({ version: browser.version(), viewport, logs, errors }, null, 2) + '\n',
  )
  console.log('Browser checks passed', logs.length)
} finally {
  await browser.close()
}
