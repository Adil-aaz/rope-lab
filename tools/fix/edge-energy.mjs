import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { rolldown } from 'rolldown'
import assert from 'node:assert/strict'
import { bench } from '../../src/physics/manipulation.ts'
import { sample } from '../../src/physics/materials.ts'
// Instrument the same kernel inside a separate diagnostic Worker. The timed
// application's own worker and compiled artifact are left untouched.
const source = readFileSync('tools/energy03d.mjs', 'utf8')
const definitions = source.slice(source.indexOf('function setup('), source.indexOf('if (process.argv[1]'))
const libs = ['model', 'manipulation', 'metrics', 'selfScenes', 'materials', 'bundle']
const entry =
  libs.map((f) => 'import * as ' + f + " from '../src/physics/" + f + ".ts'").join('\n') +
  '\n' +
  definitions +
  '\nconst lib=Object.assign({},' +
  libs.join(',') +
  `)\nself.onmessage=({data:x})=>{
  const rows=Array.from({length:8},(_,i)=>energy(lib,'E0'+(i+1)))
  const local=lib.bench('tension',96,lib.sample('Flexible'))
  const initialDX=Math.max(...x.map((v,j)=>Math.abs(v-local.r.x[j])))
  local.r.x.set(x)
  const shared=energy({...lib,bench:()=>local},'E08')
  self.postMessage({rows,initialDX,shared})
}`
writeFileSync('dist/audit.mjs', entry)
let instrumented = false
const bundle = await rolldown({
  input: 'dist/audit.mjs',
  plugins: [
    {
      name: 'audit',
      transform(s, id) {
        if (!id.endsWith('model.ts')) return
        instrumented = true
        return s
          .replace('old.set(x)', "r.audit('before'); old.set(x)")
          .replace('blockLengths(r)', "{r.audit('start'); blockLengths(r); r.audit('length')}")
          .replace('contacts.bending(r, p)', "{contacts.bending(r,p);r.audit('bend')}")
      },
    },
  ],
})
const { output } = await bundle.generate({ format: 'iife', name: 'Ledger' })
await bundle.close()
assert.ok(instrumented)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await page.goto(pathToFileURL('dist/Rope-Lab-03D-FIX.html').href + '?inspect')
  await page.click('#play')
  const { rows, initialDX, shared } = await page.evaluate(
    ([code, x]) =>
      new Promise((resolve, reject) => {
        const w = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
        w.onerror = (e) => reject(new Error(e.message))
        w.onmessage = (e) => {
          w.terminate()
          resolve(e.data)
        }
        w.postMessage(x)
      }),
    [output[0].code, Array.from(bench('tension', 96, sample('Flexible')).r.x)],
  )
  const q = rows.at(-1)
  const ratio = Math.abs(q.residual / q.sum.external)
  const result = {
    edge: browser.version(),
    initialDX,
    shared,
    sharedResidualDifference:
      shared.residual -
      JSON.parse(readFileSync('results/energy-fix.json')).rows.find((q) => q.id === 'E08').residual,
    E1: rows.every((x) => x.pass) ? 'PASS' : 'FAIL',
    E2: ratio < 0.05 ? 'PASS' : 'FAIL',
    ratio,
    rows,
  }
  writeFileSync('results/edge-energy-fix.json', JSON.stringify(result, null, 2) + '\n')
  console.log(result.E1, result.E2, ratio)
  assert.equal(result.E1, 'PASS')
} finally {
  await browser.close()
}
