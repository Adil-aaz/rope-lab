import { bench } from '../../src/physics/manipulation.ts'
import { sample } from '../../src/physics/materials.ts'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const rows = []
for (const n of [96, 192, 384]) {
  function start(swap) {
    const s = bench('dual', n, sample('Flexible'))
    for (const [u, x, z] of [
      [0.3, -0.26, 0.05],
      [0.7, 0.26, -0.05],
    ]) {
      const side = x < 0 !== swap ? 'Left' : 'Right'
      s.c.grab(s.r, n * u, side)
      s.c.move([x, 0.11, z], side)
    }
    return s
  }
  const a = start(false),
    b = start(true)
  let dx = 0,
    dv = 0,
    k = 0
  for (let i = 0; i < 480; i++) {
    a.c.advance(a.r)
    b.c.advance(b.r)
    k += a.c.substeps
    for (let j = 0; j < a.r.x.length; j++) {
      dx = Math.max(dx, Math.abs(a.r.x[j] - b.r.x[j]))
      dv = Math.max(dv, Math.abs(a.r.v[j] - b.r.v[j]))
    }
  }
  const c = a.c
  const q = {
    n,
    dx,
    dv,
    k,
    ticks: a.r.ticks,
    depth: c.maxDepth,
    strain: c.peakStrain,
    speed: c.peakSpeed,
    retries: c.retries,
    work: c.workByHand,
    swapped: b.c.workByHand,
    travel: c.maxTravel,
    bound: c.bound,
    min: c.minLength,
    excess: c.maxExcess,
    limit: 0.0005 * c.scale,
  }
  q.pass =
    !dx &&
    !dv &&
    q.depth <= 0.0003 &&
    q.travel <= 0.003 &&
    q.bound > 0 &&
    q.min > 0.72 / n &&
    q.excess <= q.limit
  console.log(n, q.pass, q.retries)
  rows.push(q)
}
writeFileSync('results/stress-03e.json', JSON.stringify(rows, null, 2) + '\n')
assert.ok(rows.every((q) => q.pass))
