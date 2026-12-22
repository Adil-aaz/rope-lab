import { revision, base } from './revision03d.mjs'
import { knot, pull, stats } from './replay03b.mjs'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import assert from 'node:assert/strict'
import * as now from '../src/physics/manipulation.ts'
import { cycle } from '../src/physics/bundle.ts'
import { sample } from '../src/physics/materials.ts'
const libs = { C: await revision('base'), D: now }
function run(version, id, n, count) {
  const lib = libs[version],
    obj = id === 'T07' ? knot(lib, n) : lib.bench('tension', n, sample('Flexible'))
  const { r, c } = obj,
    hash = createHash('sha256'),
    step = [],
    batch = [],
    pairs = [],
    found = [],
    k = []
  let ms = 0,
    substeps = 0
  const block = new Float64Array(r.x.length * 32)
  for (let i = 0; i < count; i++) {
    const start = performance.now()
    for (let j = 0; j < 16; j++) {
      if (id === 'T07') pull(obj)
      else r.force[3 * n] = -cycle(r.time)
      const a = performance.now()
      c.advance(r)
      step.push(performance.now() - a)
      block.set(r.x, j * 2 * r.x.length)
      block.set(r.v, (j * 2 + 1) * r.x.length)
      pairs.push(c.count)
      found.push(c.candidateCount)
      k.push(c.substeps)
      substeps += c.substeps
    }
    const elapsed = performance.now() - start
    batch.push(elapsed)
    ms += elapsed
    hash.update(block)
  }
  return {
    id,
    n,
    version,
    ms,
    seconds: r.time,
    rate: (r.time * 1000) / ms,
    step: stats(step),
    batch: stats(batch),
    pairs: stats(pairs),
    found: stats(found),
    k: stats(k),
    substeps,
    retries: c.retries,
    energyRetries: c.energyRetries,
    depth: c.maxDepth,
    strain: c.peakStrain,
    speed: c.peakSpeed,
    min: c.minLength,
    bound: c.bound,
    travel: c.maxTravel,
    excess: c.maxExcess,
    limit: 0.0005 * c.scale,
    hash: hash.digest('hex'),
    safe:
      c.minLength > 0.5 * r.l &&
      c.bound > 0 &&
      c.maxDepth <= 0.025 * r.mat.diameter &&
      c.maxTravel <= 0.25 * r.mat.diameter &&
      c.maxExcess <= 0.0005 * c.scale &&
      Number.isFinite(c.peakStrain),
  }
}
const report = { base, cpu: cpus()[0].model, node: process.version, rows: [] }
const repeat = process.argv.includes('--repeat96')
for (const n of repeat ? [96] : [96, 192, 384])
  for (const id of ['T07', 'M06']) {
    if (n === 96) for (const v of 'CD') run(v, id, n, 36)
    let ref
    for (const v of n === 96 ? 'CDDC' : 'CD') {
      const q = run(v, id, n, id === 'T07' ? 360 : 240)
      ref ??= q
      q.match =
        q.hash === ref.hash &&
        q.retries === ref.retries &&
        q.substeps === ref.substeps &&
        q.depth === ref.depth &&
        q.strain === ref.strain
      report.rows.push(q)
      console.log(n, id, v, q.ms, q.safe, q.match)
      writeFileSync(
        repeat ? 'results/repeat96-03d.json' : 'results/perf-03d.json',
        JSON.stringify(report, null, 2) + '\n',
      )
      assert.ok(q.safe && q.match)
    }
  }
