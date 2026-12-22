import { revision } from './revision03d.mjs'
import { writeFileSync } from 'node:fs'
import { stats } from './replay03b.mjs'
import assert from 'node:assert/strict'
const lib = await revision('profile', (file, s) =>
  file === 'self.ts' ? s.replaceAll('metrics(r)', 'this.measuredEnergy(r)') : s,
)
function sample(mode) {
  const { r, c } = lib.bench('tension', 96, lib.sample('Flexible'))
  c.measuredEnergy = lib.metrics
  for (let i = 0; i < 3360; i++) {
    r.force[288] = -lib.cycle(r.time)
    c.advance(r)
  }
  const times = {},
    residual = [],
    passes = []
  let k = 0
  if (mode === 'detail') c.profile = true
  for (const name of ['sweep', 'afterProjection', 'bending', 'depth', 'measuredEnergy', 'find']) {
    const fn = c[name].bind(c),
      log = (times[name] = { calls: 0, ms: 0 })
    c[name] = (...args) => {
      const t = performance.now()
      const val = fn(...args)
      log.calls++
      log.ms += performance.now() - t
      if (name === 'afterProjection') {
        if (mode === 'residual') {
          let worst = 0
          for (const key of c.candidates) {
            const i = Math.floor(key / r.n),
              j = key % r.n
            const gap = r.mat.diameter - c.tmp.measure(r.x, i, j)
            if (gap > worst) worst = Math.max(worst, gap - c.allowance(r, i, j))
          }
          ;(residual[k] ??= []).push(worst)
        }
        k++
      }
      return val
    }
  }
  const start = performance.now()
  for (let i = 0; i < 480; i++) {
    k = 0
    c.advance(r)
    passes.push(k)
  }
  const ms = performance.now() - start
  const other =
    ms -
    times.sweep.ms -
    times.afterProjection.ms -
    times.bending.ms -
    times.depth.ms -
    times.measuredEnergy.ms
  assert.equal(c.retries, 0)
  return {
    ms,
    times,
    other,
    nested: c.timing,
    iterations: stats(passes),
    residual: residual.map((a) => ({
      samples: a.length,
      above: a.filter((v) => v >= 1e-8).length,
      ...stats(a),
    })),
  }
}
const report = { outer: sample('outer'), detail: sample('detail'), convergence: sample('residual') }
writeFileSync(process.argv[2] ?? 'results/profile-03d.json', JSON.stringify(report, null, 2) + '\n')
console.log(report.outer, report.detail.nested, report.convergence.residual.at(-1))
