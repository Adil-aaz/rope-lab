import { stand, energy } from './energy03d.mjs'
import { writeFileSync } from 'node:fs'
const runs = []
for (const [passes, hz] of [
  [4, 3840],
  [8, 1920],
  [4, 960],
]) {
  const lib = await stand(passes)
  const q = energy(lib, 'E08', hz)
  runs.push(q)
  console.log(passes, hz, q.seconds, q.pass, q.retries, q.error, q.residual, q.residual / q.sum.external)
  writeFileSync('results/sensitivity-03d.json', JSON.stringify(runs, null, 2) + '\n')
}
