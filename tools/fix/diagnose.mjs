import { rolldown } from 'rolldown'
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { trace } from './trace.mjs'
const bundle = await rolldown({ input: 'tools/fix/trace.mjs' })
const { output } = await bundle.generate({ format: 'iife', name: 'Lab' })
await bundle.close()
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const report = {
  node: process.version,
  edge: browser.version(),
  columns: ['state', 'topology', 'BVHandCandidates', 'substeps', 'retries', 'commands', 'stick', 'slip'],
  logs: {},
}
const diff = (a, b) => a.findIndex((v, i) => JSON.stringify(v) !== JSON.stringify(b[i]))
const delta = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])))
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: output[0].code })
  for (const name of ['tension', 'hands']) {
    const log = JSON.parse(readFileSync('results/input-' + name + '-03d.json'))
    const edge = (tick = 0) => page.evaluate(([q, t]) => Lab.trace(q, t), [log, tick])
    const a = trace(log),
      b = await edge(),
      bb = await edge(),
      aa = trace(log)
    const first = report.columns.map((_, k) => a.rows.findIndex((r, i) => r[k] !== b.rows[i][k]) + 1)
    const same = (q, r) => diff(q.rows, r.rows) < 0 && q.initial === r.initial
    const q = {
      first,
      D01: same(a, aa) && same(b, bb),
      D03: first[5] === 0 && a.ticks === log.end && b.ticks === log.end,
      D04: first.slice(1).every((x) => !x),
      x: delta(a.x, b.x),
      v: delta(a.v, b.v),
      initial: [a.initial, b.initial],
      ticks: log.end,
      depth: [a.depth, b.depth],
      strain: [a.strain, b.strain],
    }
    q.D02 = q.x <= 1e-9 && q.v <= 1e-8
    if (first[0]) {
      const u = trace(log, first[0]),
        v = await edge(first[0])
      for (const field of ['stages', 'math']) {
        const j = diff(u[field], v[field])
        q[field] =
          j < 0 ? null : { index: j, node: u[field][j], edge: v[field][j], previous: u[field][j - 1] }
      }
      q.atFirst = [a.rows[first[0] - 1], b.rows[first[0] - 1]]
    }
    report.logs[name] = q
    console.log(name, q)
    writeFileSync(
      'results/trace-' + name + '-fix.json',
      JSON.stringify({ node: a.rows, edge: b.rows }) + '\n',
    )
    writeFileSync('results/replay-fix.json', JSON.stringify(report, null, 2) + '\n')
  }
} finally {
  await browser.close()
}
