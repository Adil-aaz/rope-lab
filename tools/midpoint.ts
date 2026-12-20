import { grids, material, dt } from '../src/physics/model.ts'
import { metrics } from '../src/physics/metrics.ts'
import { create } from '../src/physics/scenes.ts'
import { MidpointRelease } from '../src/physics/midpoint.ts'
import { writeFileSync } from 'node:fs'
const csv = ['N,t_s,K_J,Us_J,Ub_J,E_J,error_J,xTip_m']
const results = grids.map((n) => {
  const r = create('A4', n, 'XPBD-block')
  const midpoint = new MidpointRelease(r)
  const E0 = metrics(r).total
  let worst = 0,
    Kmax = 0,
    peak = 0,
    inward = false
  for (let i = 0; i <= 3 / dt; i++) {
    if (i) midpoint.advance(r)
    if (i === 1) inward = r.x[3 * n] < 1.02 * material.length
    const q = metrics(r)
    worst = Math.max(worst, Math.abs(q.total / E0 - 1))
    peak = Math.max(peak, q.total / E0)
    Kmax = Math.max(Kmax, q.kinetic)
    if (i % 16 === 0)
      csv.push([n, r.time, q.kinetic, q.axial, q.bending, q.total, q.total - E0, r.x[n * 3]].join(','))
  }
  return {
    n,
    E0,
    worst,
    peak,
    Kmax,
    inward,
    end: metrics(r).total,
    pass: inward && worst <= 0.05 && peak <= 1.05 && Kmax > 0,
  }
})
console.table(results)
writeFileSync('results/midpoint.csv', csv.join('\n') + '\n')
writeFileSync('results/midpoint.json', JSON.stringify(results, null, 2))
