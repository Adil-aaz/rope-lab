import { simulate, diagram } from './stand.mjs'
import { K01, K02 } from './plans.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'

const dir = 'results/04D/'
mkdirSync(dir, { recursive: true })
const ghost = {}
for (const [name, p] of Object.entries({ K01, K02 })) {
  const { r, c, log, trace, stages } = simulate(p, { save: 76 })
  const q = diagram(r.x)
  console.log(name, q.seq.join(','), q.signs.join(','), c.retries, c.peakStrain)

  writeFileSync(dir + name + '.json', JSON.stringify(log))
  ghost[name] = { t: stages.map((s) => s.tick), frames: trace.map((a) => a[1]) }
}
writeFileSync('src/lessons/ghost.json', JSON.stringify(ghost))
