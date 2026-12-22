import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import { trace } from '../fix/trace.mjs'
import { createHash } from 'node:crypto'
import { rolldown } from 'rolldown'
import { actions } from '../../src/physics/session.ts'
import assert from 'node:assert/strict'
const bundle = await rolldown({ input: 'tools/fix/trace.mjs' })
const { output } = await bundle.generate({ format: 'iife', name: 'Lab' })
await bundle.close()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const report = {
  edge: browser.version(),
  node: process.version,
  sha256: createHash('sha256').update(readFileSync('dist/Rope-04B.html')).digest('hex'),
  rows: [],
  errors: [],
}
const hash = (a) => createHash('sha256').update(JSON.stringify(a)).digest('hex')
const delta = (x, y) => Math.max(...x.map((a, i) => Math.abs(a - y[i])))
const same = (a, b) => ['x', 'v'].every((k) => a[k].every((x, i) => Object.is(x, b[k][i])))
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, offline: true })
  page.on('pageerror', (e) => report.errors.push(String(e)))
  await page.goto(pathToFileURL('dist/Rope-04B.html').href + '?legacy&inspect')
  await page.click('#play')
  await page.addScriptTag({ content: output[0].code })
  for (const name of [
    'replay-dual-grip-03e',
    'replay-free-loop-03e',
    'replay-threading-03e',
    'replay-camera-grips-03e',
    'replay-pointer-03e',
    'input-hands-03d',
    'input-tension-03d',
    'input-hands-fix',
    'input-tension-fix',
    ...['pass', 'archive', 'loosen', 'lift', 'sag', 'tension'].map((x) => 'replay-' + x + '-04b'),
  ]) {
    const log = JSON.parse(readFileSync('results/' + name + '.json'))
    if (log.initial.id === 'dual')
      log.events.forEach(({ actions: a, input }, i) =>
        assert.deepEqual(a, actions(log.events[i - 1]?.input, input)),
      )
    const a = trace(log),
      aa = trace(log)
    const actual = () => page.evaluate((q) => window.ropeReplay(q), log)
    const worker = await actual(),
      again = await actual()
    const b = await page.evaluate((q) => Lab.trace(q), log)
    const first = a.rows.findIndex((r, i) => r.some((x, k) => x !== b.rows[i][k])) + 1
    const x = delta(worker.x, a.x),
      v = delta(worker.v, a.v)
    const row = {
      name,
      end: log.end,
      events: log.events.length,
      commands: hash(log.events),
      node: hash(a.rows),
      edge: hash(b.rows),
      first,
      x,
      v,
      sameNode: same(a, aa) && hash(a.rows) === hash(aa.rows),
      sameEdge: same(worker, again) && same(worker, b),
      substeps: a.rows.reduce((n, r) => n + r[3], 0),
      retries: a.rows.at(-1)[4],
      depth: a.depth,
      strain: a.strain,
    }
    row.pass =
      !first &&
      row.sameNode &&
      row.sameEdge &&
      x <= 1e-9 &&
      v <= 1e-8 &&
      [worker, again, a, aa, b].every((q) => q.ticks === log.end)
    console.log(name, first, x, v, row.pass)
    report.rows.push(row)
    writeFileSync('results/determinism-04b.json', JSON.stringify(report, null, 2) + '\n')
  }
  assert.ok(report.rows.every((q) => q.pass) && !report.errors.length)
} finally {
  await browser.close()
}
