import { api, knot, pull, stats } from './replay03b.mjs'
import { writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const libs = { B: await api('baseline03b'), C: await api('current') }
function run(id, batches) {
  const obj = knot(libs[id], 96)
  const { r, c } = obj
  const batch = []
  const a = performance.now()
  for (let i = 0; i < batches; i++) {
    const b = performance.now()
    for (let j = 0; j < 16; j++) {
      pull(obj)
      c.advance(r)
    }
    batch.push(performance.now() - b)
  }
  const ms = performance.now() - a
  const hash = createHash('sha256').update(r.x).update(r.v).digest('hex')
  return { id, ms, batch: stats(batch), time: r.time, retries: c.retries, hash }
}
// Equal warmup, reverse order on the second pair.
for (const id of 'BC') run(id, 36)
const runs = Array.from('BCCB', (id) => run(id, 360))
writeFileSync('results/compare-03c.json', JSON.stringify(runs, null, 2) + '\n')
console.table(runs.map(({ id, ms, time }) => ({ id, ms, time })))
assert.equal(new Set(runs.map((q) => q.hash)).size, 1)
