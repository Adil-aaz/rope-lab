import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { replay } from '../../src/physics/session.ts'
import { frame, proof } from './geometry.mjs'
const log = JSON.parse(readFileSync('results/replay-threading-03e.json'))
const start = 4990,
  stop = 5078
const sim = replay({ ...log, end: start, events: log.events.filter((q) => q.tick <= start) })
const offsets = [0.02, 0.022, 0.025, 0.028, 0.03]
const frames = offsets.map(() => [])
for (let i = start; i <= stop; i++) {
  if (i !== start) {
    for (const e of log.events.filter((e) => e.tick === i - 1 && e.tick !== start)) sim.apply(e.input)
    sim.step(null)
  }
  for (const [j, h] of offsets.entries()) frames[j].push(frame(sim.r, 21, 62, h))
}
const results = frames.map((series, i) => {
  const { frames: details, ...q } = proof(series)
  return {
    height: offsets[i],
    before: details[0].signed,
    after: details.at(-1).signed,
    minClosure: Math.min(...series.map((f) => f.closure)),
    ...q,
  }
})
console.table(
  results.map((q) => [q.height, q.status, q.hits.length, q.hits[0]?.tick, q.before, q.after, q.folds]),
)
writeFileSync('results/aperture-03e.json', JSON.stringify(results, null, 2) + '\n')
const reference = JSON.parse(readFileSync('results/pass-through-03e.json'))
assert.deepEqual(reference.hits, results[2].hits)
assert.equal(results[2].status, 'PASS')
