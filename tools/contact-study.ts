import { suite } from './checks02b.ts'
import { writeFileSync } from 'node:fs'
import { preflight } from './preflight.ts'
import { Bending } from '../src/physics/vectorBend.ts'
import { grids, type Rope, step } from '../src/physics/model.ts'
const compare = grids.map((n) => {
  const scene = new WeakMap<Rope, Bending>()
  return preflight(n, 1, (r) => {
    let c = scene.get(r)
    if (!c) {
      c = new Bending(n)
      scene.set(r, c)
    }
    // Same integrator and bending path with no collisions. The arc straddles
    // the origin so bypass geometry altogether.
    step(r, { project() {}, bending: (obj, p) => c!.solve(obj, p) })
  })
})
writeFileSync('results/rotation-02b.json', JSON.stringify(compare, null, 2) + '\n')
const data = suite()
console.table(data.pass)
writeFileSync('results/contact-02b.json', JSON.stringify(data, null, 2) + '\n')
if (!Object.values(data.pass).every(Boolean)) process.exitCode = 1
