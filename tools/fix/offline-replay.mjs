import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import { replay } from '../../src/physics/session.ts'
import { digest } from './trace.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const result = { version: browser.version(), node: process.version, rows: [], errors: [] }
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  page.on('pageerror', (e) => result.errors.push(String(e)))
  await page.goto(pathToFileURL('dist/Rope-Lab-03D-FIX.html').href + '?inspect')
  await page.click('#play')
  for (const scenario of ['hands', 'tension']) {
    const log = JSON.parse(readFileSync('results/input-' + scenario + '-03d.json'))
    const { r } = replay(log)
    const run = () => page.evaluate((q) => window.ropeReplay(q), log)
    const a = await run(),
      b = await run()
    const exact = (p, q) =>
      ['x', 'v'].every(
        (key) => p[key].length === q[key].length && p[key].every((x, i) => Object.is(x, q[key][i])),
      )
    const delta = (key) => Math.max(...a[key].map((x, i) => Math.abs(x - r[key][i])))
    const x = delta('x'),
      v = delta('v')
    const ok =
      a.ticks === b.ticks &&
      a.ticks === r.ticks &&
      a.ticks === log.end &&
      exact(a, b) &&
      x <= 1e-9 &&
      v <= 1e-8
    result.rows.push({
      scenario,
      ticks: r.ticks,
      x,
      v,
      exactEdge: exact(a, b),
      exactNode: exact(a, r),
      nodeDigest: digest(r.x, r.v),
      edgeDigest: digest(Float64Array.from(a.x), Float64Array.from(a.v)),
      ok,
    })
  }
  writeFileSync('results/offline-replay-fix.json', JSON.stringify(result, null, 2) + '\n')
  assert.deepEqual(result.errors, [])
  assert.ok(result.rows.every((q) => q.ok))
} finally {
  await browser.close()
}
