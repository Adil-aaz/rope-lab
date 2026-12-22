import { rolldown } from 'rolldown'
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const fixtures = JSON.parse(readFileSync('results/fixtures-fix.json'))
assert.equal(fixtures.length, 11)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const check = process.argv.includes('--check-native')
const report = check
  ? JSON.parse(readFileSync('results/core-fix.json'))
  : { edge: browser.version(), ticks: 96, rows: [] }
if (check) {
  assert.equal(browser.version(), report.edge)
  assert.equal(report.rows.length, 209)
  writeFileSync(
    'results/native-control-initial-fix.json',
    JSON.stringify(
      report.rows.filter((x) => x.v === 'J'),
      null,
      2,
    ) + '\n',
  )
  report.rows = report.rows.filter((x) => x.v !== 'J')
}
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  // Extra J: category A JS changes only, with the original native angle.
  for (const v of check ? 'J' : 'ABCJ') {
    let replaced = false
    const bundle = await rolldown({
      input: 'dist/fix-' + (v === 'J' ? 'B' : v) + '/src/micro.mjs',
      plugins:
        v === 'J'
          ? [
              {
                name: 'native',
                load(id) {
                  if (id.endsWith('angle.ts')) {
                    replaced = true
                    return 'export const bendAngle=Math.atan2'
                  }
                },
              },
            ]
          : [],
    })
    const { output } = await bundle.generate({ format: 'iife', name: 'Controls' })
    if (v === 'J') assert.ok(replaced)
    await bundle.close()
    await page.evaluate(
      ([v, code]) => {
        window.workers ??= {}
        window.workers[v] = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
      },
      [v, output[0].code],
    )
  }
  const run = (v, f) =>
    page.evaluate(
      ([v, f]) =>
        new Promise((resolve, reject) => {
          const w = window.workers[v]
          w.onmessage = (e) => resolve(e.data)
          w.onerror = (e) => reject(new Error(e.message))
          w.postMessage(f)
        }),
      [v, f],
    )
  for (const v of check ? 'J' : 'ABCJ') for (const f of fixtures) await run(v, f)
  for (const f of fixtures) {
    const refs = {}
    if (check) refs.A = report.rows.find((x) => x.v === 'A' && x.n === f.state.n && x.id === f.id).hash
    for (const v of check ? 'J' : 'ABCCBA'.repeat(3) + 'J') {
      const q = await run(v, f)
      refs[v] ??= q.hash
      q.repeat = refs[v] === q.hash
      q.match = refs[v === 'J' || v === 'A' ? 'A' : 'B'] === q.hash
      report.rows.push({ v, ...q })
    }
    console.log(f.id, f.state.n, refs)
    if (!check) writeFileSync('results/core-fix.json', JSON.stringify(report, null, 2) + '\n')
  }
  if (check) writeFileSync('results/core-fix.json', JSON.stringify(report, null, 2) + '\n')
  assert.ok(report.rows.every((q) => q.match && q.repeat && q.safe))
} finally {
  await browser.close()
}
