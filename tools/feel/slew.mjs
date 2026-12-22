import { revision } from '../revision03d.mjs'
import { writeFileSync } from 'node:fs'
const data = []
for (const speed of [0.625, 1.25, 2.5]) {
  const lib = await revision('slew', (f, s) =>
    f === 'manipulation.ts' ? s.replace('1.25 * h', speed + ' * h') : s,
  )
  for (const classic of [true, false]) {
    const { r, c } = lib.bench('dual', 96, lib.workshopMaterial(classic))
    c.grab(r, 96, 'Right')
    c.move([0.66, 0.066, 0], 'Right')
    const g = c.right,
      trace = []
    for (let i = 0; i < 600; i++) {
      c.advance(r)
      trace.push([
        r.ticks,
        lib.dist(g.goal, g.target),
        lib.dist(g.target, lib.at(r, 96)),
        lib.dist(g.goal, lib.at(r, 96)),
        g.force,
      ])
    }
    const time = (k) => (trace.find((a) => a[k] < 0.001)?.[0] ?? 0) / 1.92
    const row = {
      speed,
      classic,
      msTo1mm: time(1),
      pointMsTo1mm: time(3),
      force: Math.max(...trace.map((a) => a[4])),
      peakSpring: Math.max(...trace.map((a) => a[2])),
      retries: c.retries,
    }
    console.log(row)
    data.push({ ...row, trace })
  }
}
writeFileSync('results/slew-04b.json', JSON.stringify(data) + '\n')
