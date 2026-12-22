import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { replay } from '../src/physics/session.ts'

const path = process.argv[2]
if (!path) throw Error('Usage: node tools/replay03d.mjs <recording.json> [--node]')
const log = JSON.parse(readFileSync(path, 'utf8'))
if (!log.initial?.bench || !Array.isArray(log.events)) throw Error('Expected a 03D input recording')
let state
if (process.argv.includes('--node')) {
  const { r } = replay(log)
  state = { ticks: r.ticks, x: Array.from(r.x), v: Array.from(r.v) }
} else {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
  })
  try {
    const page = await browser.newPage()
    await page.goto(pathToFileURL('dist/Rope-Lab-03D-FIX.html').href + '?inspect')
    await page.click('#play')
    state = await page.evaluate((data) => window.ropeReplay(data), log)
  } finally {
    await browser.close()
  }
}
console.log(JSON.stringify(state))
