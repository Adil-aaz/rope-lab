import { readFileSync, writeFileSync } from 'node:fs'
import { Session } from '../../src/physics/session.ts'
import { at, dist } from '../../src/physics/manipulation.ts'
import assert from 'node:assert/strict'
const log = JSON.parse(readFileSync('results/replay-threading-03e.json'))
const start = () =>
  new Session({
    state: log.initial,
    serial: 0,
    stats: { lost: 0, D: 0, maxDepth: 0, slideLoss: 0, peakSpeed: 0, peakStrain: 0, totalWork: 0 },
  })
const a = start(),
  b = start()
let dx = 0,
  dv = 0,
  min = Infinity,
  both = 0
const history = []
for (let i = 0; i < log.end; i++) {
  for (const e of log.events.filter((e) => e.tick === i)) {
    a.apply(e.input)
    const { grip, dual, ...common } = e.input
    const { Left, Right } = dual.generation
    b.apply({
      ...common,
      grip: dual.right,
      dual: { right: grip, generation: { Left: Right, Right: Left } },
    })
  }
  a.step(null)
  b.step(null)
  const { r, c } = a
  if (c.grip?.force > 0 && c.right?.force > 0) both++
  for (let j = 0; j < r.x.length; j++) {
    dx = Math.max(dx, Math.abs(r.x[j] - b.r.x[j]))
    dv = Math.max(dv, Math.abs(r.v[j] - b.r.v[j]))
  }
  const pairs = c.active.map((f) => {
    const u = f.i + f.s,
      v = f.j + f.t,
      p = at(r, u),
      q = at(r, v)
    const gap = dist(p, q)
    min = Math.min(gap, min)
    return { u, v, p, q, gap, height: q[1] - p[1] }
  })
  if ([250, 1595, 2815, 3175, 4287, 4493, 4990, 5045, 5046, 5078, 5423].includes(r.ticks))
    history.push({ tick: r.ticks, pairs })
}
const pass =
  dx <= 1e-9 &&
  dv <= 1e-8 &&
  min >= 0.0117 &&
  Number.isFinite(min) &&
  both > 0 &&
  a.c.maxDepth <= 0.0003 &&
  a.c.bound > 0
const result = { dx, dv, min, both, pass, work: a.c.workByHand, swapped: b.c.workByHand, history }
writeFileSync('results/crossing-03e.json', JSON.stringify(result, null, 2) + '\n')
console.log({ dx, dv, min, both, pass })
assert.ok(pass)
