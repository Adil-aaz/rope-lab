import { bench } from '../../src/physics/manipulation.ts'
import { workshopMaterial } from '../../src/physics/materials.ts'
import { apply, trial } from './plans.mjs'
import { writeFileSync } from 'node:fs'
const rows = []
for (const classic of [true, false])
  for (const id of ['pull', 'loosen']) {
    const { r, c } = bench('dual', 96, workshopMaterial(classic))
    const { commands, end } = trial(id)
    const saved = c.beginAttempt.bind(c)
    let t = 0,
      attempts = [],
      spent = 0,
      discarded = 0,
      first = 0,
      repeated = 0,
      extra = 0,
      ang = 0
    const recovered = []
    c.beginAttempt = () => {
      attempts.push(performance.now())
      saved()
    }
    while (r.ticks < end) {
      while (commands[0]?.tick === r.ticks) apply(c, r, commands.shift())
      attempts = []
      t = performance.now()
      c.advance(r)
      const done = performance.now()
      spent += done - t
      if (attempts.length > 1) {
        const rejected = attempts.at(-1) - attempts[0],
          redo = done - attempts[1]
        discarded += rejected
        repeated += redo
        first += attempts[1] - attempts[0]
        recovered.push([r.ticks, attempts.length - 1, c.substeps, rejected, redo])
      } else if (c.substeps > 1) extra++
      for (let j = 3; j < r.x.length - 3; j += 3) {
        let a = 0,
          b = 0,
          d = 0
        for (let k = j; k < j + 3; k++) {
          const x = r.x[k] - r.x[k - 3],
            y = r.x[k + 3] - r.x[k]
          a += x * x
          b += y * y
          d += x * y
        }
        ang = Math.max(ang, Math.acos(Math.min(1, Math.max(-1, d / Math.sqrt(a * b)))))
      }
    }
    rows.push({
      classic,
      id,
      spent,
      discarded,
      repeated,
      first,
      extra,
      turn: (ang * 180) / Math.PI,
      retries: c.retries,
      ticks: r.ticks,
      recovered,
    })
  }
writeFileSync('results/recovery-04b.json', JSON.stringify(rows) + '\n')
