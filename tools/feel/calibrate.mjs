import { bench, at, dist } from '../../src/physics/manipulation.ts'
import { metrics } from '../../src/physics/metrics.ts'
import { workshopMaterial } from '../../src/physics/materials.ts'
import { writeFileSync } from 'node:fs'
const A = workshopMaterial(true),
  D = workshopMaterial()
const curves = [],
  hands = []
for (const [id, mat] of Object.entries({ A, B: { ...A, EA: D.EA }, C: { ...A, gripK: D.gripK }, D })) {
  for (const N of [0.5, 1, 1.5, 2.2]) {
    const { r, c } = bench('dual', 96, mat)
    r.gravity = 0
    c.floorEnabled = false
    let settled = null,
      inside = 0,
      peakK = 0,
      peakV = 0,
      loaded,
      peakF = 0
    const series = []
    for (let i = 0; i < 5760; i++) {
      const f = i < 2880 ? N : 0
      r.force[0] = -f
      r.force[288] = f
      c.advance(r)
      const q = metrics(r),
        eps = q.length / mat.length - 1
      if (i < 2880) {
        if (Math.abs(eps * mat.EA - N) <= 0.05 * N) inside++
        else inside = 0
        if (inside === 96 && settled == null) settled = (i - 94) / 1920
        loaded = { length: q.length, strain: eps, tension: q.left, error: Math.abs((eps * mat.EA) / N - 1) }
      } else {
        peakV = Math.max(peakV, Math.abs(r.v[288] - r.v[0]))
        peakK = Math.max(peakK, q.kinetic)
      }
      peakF = Math.max(peakF, q.left)
      if (i % 6 === 0 || i === 2879 || i === 5759)
        series.push([r.time, eps, q.left, q.total, q.kinetic, r.v[288] - r.v[0]])
    }
    curves.push({
      id,
      N,
      mat,
      L0: mat.length,
      settled,
      loaded,
      peakK,
      peakV,
      peakF,
      residual: series.at(-1)[1],
      series,
    })
  }
  for (const mode of ['static', 'slow', 'fast']) {
    const { r, c } = bench('dual', 96, mat)
    r.gravity = 0
    c.floorEnabled = false
    c.grab(r, 0)
    c.grab(r, 96, 'Right')
    const offset = 1.5 * (mat.length / 2 / mat.EA + 1 / (mat.gripK ?? 170))
    let maxLag = 0,
      maxSpring = 0,
      maxForce = 0
    const trace = []
    for (let i = 0; i < 1650; i++) {
      const x = mode === 'static' ? offset : mode === 'slow' ? 0.06 * Math.min(1, i / 1050) : 0.06
      c.move([-0.72 - x, 0.006, 0])
      c.move([0.72 + x, 0.006, 0], 'Right')
      c.advance(r)
      const g = c.right,
        p = at(r, g.u),
        lag = dist(g.goal, g.target),
        spring = dist(p, g.target)
      maxLag = Math.max(maxLag, lag)
      maxSpring = Math.max(maxSpring, spring)
      maxForce = Math.max(maxForce, g.force)
      if (i % 5 === 0 || i === 1649)
        trace.push([r.time, lag, spring, g.force, p[0], g.goal[0], g.target[0]])
    }
    const last = trace.at(-1)
    hands.push({
      id,
      mode,
      maxLag,
      maxSpring,
      maxForce,
      force: last[3],
      error: last[2],
      compliance: last[2] / last[3],
      trace,
    })
  }
  console.log(
    id,
    curves.at(-1).settled,
    curves.at(-1).loaded,
    curves.at(-1).residual,
    hands.at(-3).compliance,
  )
  writeFileSync('results/calibration-04b.json', JSON.stringify({ curves, hands }) + '\n')
}
