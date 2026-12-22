import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const read = (file) => JSON.parse(readFileSync('results/' + file + '-03e.json'))
const data = read('perf-paired')
const ref = read('perf')
assert.ok(data.sha256 === ref.sha256 && data.edge === ref.edge)
assert.ok(data.power.every((p) => p.BatteryStatus === 2) && !data.changes && !data.errors.length)
function stats(values) {
  const a = values.slice().sort((a, b) => a - b)
  return {
    min: a[0],
    median: a[Math.ceil(a.length / 2) - 1],
    p95: a[Math.ceil(a.length * 0.95) - 1],
    max: a.at(-1),
  }
}
const result = {}
for (const id of [10, 11]) {
  const rows = data.rows.filter((r) => r.q.id === id)
  assert.ok(rows.length === 5 && rows.every((r) => r.q.safe && r.q.ticks === 4556))
  const microseconds = rows.map((r) => (r.packets.reduce((sum, p) => sum + p[0], 0) * 1000) / r.q.ticks)
  result[id === 10 ? 'rightOnly' : 'both'] = {
    rate: stats(rows.map((r) => r.q.rate)),
    fps: stats(rows.map((r) => r.q.fps)),
    workerUsPerTick: stats(microseconds),
    ack: stats(rows.flatMap((r) => r.ack.filter((a) => a[2] === 1).map((a) => a[3]))),
    floor: stats(rows.map((r) => r.q.floor)),
    strain: stats(rows.map((r) => r.q.strain)),
  }
}
const difference = []
for (let i = 0; i < 10; i += 2) {
  const [a, b] = data.rows.slice(i, i + 2).sort((x, y) => x.q.id - y.q.id)
  const cost = (r) => (r.packets.reduce((sum, p) => sum + p[0], 0) * 1000) / r.q.ticks
  difference.push(cost(b) - cost(a))
}
result.deltaUsPerTick = stats(difference)
result.differences = difference
writeFileSync('results/paired-03e.json', JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result))
