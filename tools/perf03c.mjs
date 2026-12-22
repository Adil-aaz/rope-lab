import { knot, pull, stats } from './replay03b.mjs'
import * as lib from '../src/physics/manipulation.ts'
import { cycle } from '../src/physics/bundle.ts'
import { sample } from '../src/physics/materials.ts'
import { writeFileSync, readFileSync } from 'node:fs'
import { cpus } from 'node:os'
const base = JSON.parse(readFileSync('results/perf-03b.json', 'utf8'))
function measure(n, id) {
  const obj = id === 'T07' ? knot(lib, n) : lib.bench('tension', n, sample('Flexible'))
  const { r, c } = obj
  const step = [],
    batch = [],
    pairs = [],
    found = [],
    k = []
  let error
  const start = performance.now()
  try {
    for (let i = 0; i < (id === 'T07' ? 360 : 240); i++) {
      const t = performance.now()
      for (let j = 0; j < 16; j++) {
        if (id === 'T07') pull(obj)
        else r.force[3 * n] = -cycle(r.time)
        const a = performance.now()
        c.advance(r)
        step.push(performance.now() - a)
        pairs.push(c.count)
        found.push(c.candidateCount)
        k.push(c.substeps)
      }
      batch.push(performance.now() - t)
    }
  } catch (e) {
    error = String(e)
  }
  const ms = performance.now() - start
  const prior = id === 'T07' ? base.rows.find((o) => o.n === n && !o.end) : null
  const match = prior
    ? prior.depth === c.maxDepth &&
      prior.strain === c.peakStrain &&
      prior.speed === c.peakSpeed &&
      prior.retries === c.retries
    : null
  return {
    n,
    id,
    error,
    ms,
    seconds: r.time,
    rate: (r.time * 1000) / ms,
    step: stats(step),
    batch: stats(batch),
    pairs: stats(pairs),
    found: stats(found),
    k: stats(k),
    retries: c.retries,
    depth: c.maxDepth,
    maxStrain: c.peakStrain,
    minLength: c.minLength,
    priorMs: prior?.ms,
    match,
    reasons: c.rejections.reduce((a, e) => {
      a[e.reason] = (a[e.reason] ?? 0) + 1
      return a
    }, {}),
    last: c.rejections.at(-1),
  }
}
// Separate instrumented timing to avoid contaminating wall-clock samples.
function profile() {
  const { r, c } = lib.bench('tension', 96, sample('Flexible'))
  while (r.ticks < 3360) {
    r.force[288] = -cycle(r.time)
    c.advance(r)
  }
  const log = {}
  for (const name of ['sweep', 'afterProjection', 'bending', 'depth']) {
    const fn = c[name].bind(c),
      data = (log[name] = { calls: 0, ms: 0 })
    c[name] = (...args) => {
      const a = performance.now()
      const result = fn(...args)
      data.calls++
      data.ms += performance.now() - a
      return result
    }
  }
  const a = performance.now()
  for (let i = 0; i < 480; i++) c.advance(r)
  return { ms: performance.now() - a, log, steps: 480 }
}
const report = { cpu: cpus()[0].model, node: process.version, rows: [] }
for (const id of ['T07', 'M06'])
  for (const n of [96, 192, 384]) {
    const q = measure(n, id)
    console.log(id, n, q.seconds, q.error, q.ms, q.match, q.retries)
    report.rows.push(q)
    writeFileSync('results/perf-03c.json', JSON.stringify(report, null, 2) + '\n')
  }
report.profile = profile()
writeFileSync('results/perf-03c.json', JSON.stringify(report, null, 2) + '\n')
