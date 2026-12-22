import { stand, energy } from '../energy03d.mjs'
import { workshopMaterial } from '../../src/physics/materials.ts'
import { tasks, compile, apply } from './plans.mjs'
import { writeFileSync } from 'node:fs'
const lib = await stand(4),
  rows = []
for (const version of ['A', 'D'])
  for (const id of ['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08', 'E09']) {
    for (const hz of ['E01', 'E02', 'E05'].includes(id) ? [1920, 3840] : [1920]) {
      const mat = workshopMaterial(version === 'A')
      let scene = lib.bench(id === 'E09' ? 'tension' : 'dual', 96, mat)
      if (id === 'E07') scene = lib.sceneC('parallel', 96, undefined, mat)
      const { r, c } = scene
      const plan = { E03: 'spread', E04: 'releaseOne', E05: 'releaseBoth', E06: 'gradual', E08: 'loosen' }[
        id
      ]
      const { commands, end } = compile(tasks[plan] ?? [])
      if (id === 'E01' || id === 'E02') {
        c.floorEnabled = false
        r.gravity = r.drag = 0
        for (let i = 0; i <= r.n; i++) {
          const j = 3 * i
          if (id === 'E01') r.x[j] *= 1.01
          else if (i) {
            const a = (i - 0.5) / r.n
            r.x[j] = r.x[j - 3] + r.l * Math.cos(a)
            r.x[j + 1] = r.x[j - 2] + r.l * Math.sin(a)
          }
        }
      }
      if (id === 'E07') {
        r.drag = 0
        for (let j = 0; j < r.x.length; j += 3) if (r.x[j] < 0 && r.x[j + 1] > 0) r.v[j] = 0.4
      }
      const trace = []
      const q = energy(lib, id === 'E09' ? 'E08' : 'test', hz, {
        scene,
        ticks: id === 'E09' ? hz * 5 : end ? (end * hz) / 1920 : hz * 0.1,
        apply(i) {
          while ((commands[0]?.tick * hz) / 1920 === i) apply(c, r, commands.shift())
        },
        accepted() {
          if (r.ticks % 16 === 0) {
            const m = lib.metrics(r)
            trace.push([
              r.time,
              m.kinetic,
              m.axial,
              m.bending,
              m.total,
              r.lost,
              c.slideLoss,
              c.support?.D ?? 0,
              c.totalWork ?? 0,
            ])
          }
        },
      })
      const W = q.sum.external + q.sum.grip
      const relative = Math.abs(W) > 0.001 ? Math.abs(q.residual / W) : null
      const loss = ['E01', 'E02'].includes(id) ? -q.residual / q.start.total : null
      const row = {
        ...q,
        version,
        id,
        W,
        relative,
        loss,
        trace,
        depth: c.maxDepth,
        min: r.l ? c.minLength : null,
        bound: c.bound,
        travel: c.maxTravel,
        excess: c.maxExcess,
        limit: 0.0005 * c.scale,
      }
      rows.push(row)
      console.log(version, id, hz, q.pass, q.error ?? '', loss ?? relative, q.retries, q.discrepancy)
      writeFileSync('results/energy-04b.json', JSON.stringify(rows) + '\n')
    }
  }
