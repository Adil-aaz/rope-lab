import * as lib from '../../src/physics/manipulation.ts'
import { cycle } from '../../src/physics/bundle.ts'
import { sample } from '../../src/physics/materials.ts'
import { capture } from '../../src/physics/replay.ts'
import { knot, pull } from '../replay03b.mjs'
import { writeFileSync } from 'node:fs'
const data = []
for (const n of [96, 192, 384]) {
  const flex = sample('Flexible')
  for (const id of n === 96 ? [1, 2, 3, 4, 5, 6] : [6]) {
    const obj =
      id === 5 ? knot(lib, n) : lib.bench(id === 6 ? 'tension' : id === 4 ? 'loose' : 'hands', n, flex)
    const { r, c, B } = obj
    if (id === 1 || id === 3) {
      r.drag = 0
      if (id === 1) {
        c.floorEnabled = false
        r.gravity = 0
      }
      for (let i = 0; i <= n; i++) {
        r.x.set([i * r.l, 0.02, 0], 3 * i)
        if (id === 1) r.v[3 * i] = 0.2
      }
    }
    if (id === 2) {
      c.grab(r, n)
      c.move([0.5, 0.1, 0.1])
    }
    for (const tick of id === 6 ? [3360, 4128] : [id === 5 ? 2350 : id === 3 ? 64 : 0]) {
      while (r.ticks < tick) {
        if (id === 5) pull(obj)
        if (id === 6) r.force[3 * n] = -cycle(r.time)
        c.advance(r)
      }
      data.push({ id: tick === 4128 ? 7 : id, state: capture(r, c, c.mode), B })
      console.log(n, id, tick, c.count)
    }
  }
  writeFileSync('results/fixtures-fix.json', JSON.stringify(data) + '\n')
}
