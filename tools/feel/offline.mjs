// Distribution smoke test. This file must work after copying it into an
// empty directory. No query flags or simulator test hooks are used here.
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync, copyFileSync, mkdtempSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const staged = mkdtempSync('dist/isolate-') + '/Rope-04B.html'
copyFileSync('artifacts/Rope-04B.html', staged)
const html = readFileSync(staged)
const hash = createHash('sha256').update(html).digest('hex')
assert.ok(html.equals(readFileSync('artifacts/Rope-04B.html')))
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const report = {
  edge: browser.version(),
  hash,
  bytes: html.length,
  offline: true,
  external: [],
  errors: [],
}
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 }, offline: true })
  p.setDefaultTimeout(5000)
  p.on('request', (r) => {
    if (!['data:', 'file:', 'blob:'].includes(new URL(r.url()).protocol))
      report.external.push(new URL(r.url()).protocol)
  })
  p.on('pageerror', (e) => report.errors.push(e.message))
  await p.goto(pathToFileURL(staged).href)
  await p.waitForSelector('#enter')
  assert.equal(await p.evaluate(() => typeof window.ropeTiming), 'undefined')
  await p.click('#enter')
  await p.waitForSelector('#targetCue')
  const b = await p.locator('#targetCue').boundingBox()
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await p.mouse.down()
  await p.mouse.move(b.x + 60, b.y - 60, { steps: 8 })
  await p.mouse.up()
  await p.waitForFunction(() => document.querySelector('#hudLeft small').textContent === 'Удерживает')
  await p.keyboard.press('F8')
  await p.waitForFunction(() => Number(document.querySelector('#time').dataset.ticks) > 550)
  await p.click('#play')
  await p.waitForFunction(() => document.querySelector('#status').textContent === 'Пауза')
  report.acceptedTicks = Number(await p.getAttribute('#time', 'data-ticks'))
  report.scenes = await p.locator('#scene option').count()
  await p.keyboard.press('F8')
  await p.click('#unpause')
  await p.keyboard.press('Escape')
  await p.waitForFunction(() => document.querySelector('#hudLeft small').textContent !== 'Удерживает')
  await p.click('#back')
  assert.ok(await p.isEnabled('#continue'))
  assert.deepEqual([...report.external, ...report.errors], [])
  report.status = 'PASS'
} finally {
  await browser.close()
  writeFileSync('results/offline-04b.json', JSON.stringify(report, null, 2) + '\n')
  console.log(report)
}
