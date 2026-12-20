import { create } from '../src/physics/scenes.ts'
import { step, grids } from '../src/physics/model.ts'
import { metrics } from '../src/physics/metrics.ts'
import { writeFileSync } from 'node:fs'
// Proper rotation with rows (1,2,2), (2,1,-2), (-2,2,-1) divided by 3.
export const rotate = (x: number, y: number, z: number) => [
  (x + 2 * y + 2 * z) / 3,
  (2 * x + y - 2 * z) / 3,
  (-2 * x + 2 * y - z) / 3,
]
export function turn(a: Float64Array) {
  for (let j = 0; j < a.length; j += 3) a.set(rotate(a[j], a[j + 1], a[j + 2]), j)
}
export function preflight(n: number, refine = 1, contactStep?: (r: ReturnType<typeof create>) => void) {
  const a = create('sag', n, 'XPBD-block'),
    b = create('sag', n, 'XPBD-block')
  for (const r of [a, b]) {
    r.h /= refine
    r.drag = r.gravity = 0
    for (let i = 1; i < n; i++) r.v[3 * i + 2] = 0.45 * Math.sin((2 * Math.PI * i) / n)
  }
  turn(b.x)
  turn(b.v)
  const initial = metrics(a).total
  let last = initial,
    peak = initial,
    jump = 0,
    diff = 0
  for (let k = 0; k < 960 * refine; k++) {
    const advance = contactStep ?? step
    advance(a)
    advance(b)
    const E = metrics(a).total
    peak = Math.max(peak, E)
    jump = Math.max(jump, E - last)
    last = E
    const ref = a.x.slice()
    turn(ref)
    for (let j = 0; j < ref.length; j++) diff = Math.max(diff, Math.abs(ref[j] - b.x[j]))
  }
  return {
    n,
    initial,
    last,
    peak,
    jump,
    diff,
    pass: diff <= 6e-6 && peak <= 1.01 * initial && jump <= 0.001 * initial,
  }
}
if (import.meta.main) {
  const data = grids.map((n) => preflight(n))
  console.table(data)
  writeFileSync('results/preflight-02b.json', JSON.stringify(data, null, 2))
}
