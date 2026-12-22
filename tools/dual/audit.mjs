import { stand, energy } from '../energy03d.mjs'
import { compile, loop } from './plans.mjs'
import { frame, proof } from './geometry.mjs'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const lib = await stand(4)
const ends = [
  [1, 'L', 0],
  [1, 'R', 96],
]
const spread = [...ends, [0, 'L', -755, 70, 0], [480, 'R', 755, 70, 0]]
const cases = {
  stationary: [...ends, [600, 'L', -720, 6, 0]],
  spread,
  approach: [...spread, [0, 'L', -640, 36, 65], [500, 'R', 640, 36, 65]],
  one: [...ends, [700, 'R', 685, 140, 50]],
  releaseOne: [...spread, [480, 'L']],
  releaseBoth: [...spread, [0, 'L'], [480, 'R']],
  loop: loop.slice(0, 12),
  threading: loop,
  oneControl: [
    [1, 'R', 96],
    [700, 'R', 685, 140, 50],
  ],
}
const rows = []
for (const [id, plan] of Object.entries(cases)) {
  const scene = lib.bench('dual', 96, lib.sample('Flexible')),
    { r, c } = scene
  const { commands, end } = compile(plan)
  const frames = [],
    peak = { Left: 0, Right: 0, velocity: 0 },
    crossings = []
  let k = 0,
    two = 0
  const q = energy(lib, id, 1920, {
    scene,
    ticks: end,
    apply(tick) {
      while (commands[0]?.tick === tick) {
        const { hand, release, goal, u } = commands.shift()
        if (release) c.release(hand)
        if (goal) c.move(goal, hand)
        if (u !== undefined) assert.ok(c.grab(r, u, hand))
      }
    },
    accepted() {
      k += c.substeps
      for (const g of [c.grip, c.right])
        if (g) {
          peak[g.hand] = Math.max(peak[g.hand], g.force)
          peak.velocity = Math.max(peak.velocity, Math.hypot(...g.velocity))
        }
      if (c.grip?.force > 0 && c.right?.force > 0) two++
      if (id === 'threading') {
        if (r.ticks >= 4990 && r.ticks <= 5078) frames.push(frame(r))
        if (r.ticks % 80 === 0 && r.ticks >= 2700)
          crossings.push({ tick: r.ticks, pairs: c.active.map((f) => [f.i, f.j, f.s, f.t]) })
      }
    },
  })
  const W = q.sum.left + q.sum.right + q.sum.external
  const error = Math.max(
    Math.abs(W - q.sum.grip - q.sum.external),
    Math.abs(q.sum.left - c.workByHand.Left),
    Math.abs(q.sum.right - c.workByHand.Right),
  )
  const row = {
    id,
    peak,
    two,
    W,
    workError: error,
    relative: Math.abs(W) > 0.001 ? Math.abs(q.residual / W) : null,
    k,
    depth: c.maxDepth,
    strain: c.peakStrain,
    speed: c.peakSpeed,
    travel: c.maxTravel,
    min: c.minLength,
    bound: c.bound,
    excess: c.maxExcess,
    limit: 0.0005 * c.scale,
    ...q,
  }
  rows.push(row)
  console.log(
    id,
    q.pass,
    q.error,
    q.residual,
    row.relative,
    error,
    c.maxDepth,
    c.peakStrain,
    peak,
    c.retries,
  )
  if (frames.length) {
    const cert = proof(frames)
    writeFileSync('results/pass-through-03e.json', JSON.stringify({ ...cert, crossings }, null, 2) + '\n')
    console.log(cert.status, cert.hits)
  }
}
const historical = energy(lib, 'E08')
const ratio = Math.abs(historical.residual / historical.sum.external)
writeFileSync('results/energy-03e.json', JSON.stringify({ rows, historical, ratio }, null, 2) + '\n')
assert.ok(
  rows.every(
    (q) =>
      q.pass &&
      q.workError <= 1e-9 &&
      q.excess <= q.limit &&
      q.peak.velocity <= 1.25 + 1e-12 &&
      q.peak.Left <= 2.2 + 1e-12 &&
      q.peak.Right <= 2.2 + 1e-12,
  ),
)
assert.ok(historical.pass)
