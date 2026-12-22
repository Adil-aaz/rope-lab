import { readFileSync, writeFileSync } from 'node:fs'
const read = (name) => JSON.parse(readFileSync('results/' + name + '-03e.json'))
function stats(a) {
  if (!a.length) return null
  const values = [...a].sort((a, b) => a - b)
  const pick = (p) => values[Math.ceil(values.length * p) - 1]
  return { n: a.length, min: values[0], median: pick(0.5), p95: pick(0.95), max: values.at(-1) }
}
const main = read('perf'),
  long = read('perf-long'),
  pointer = read('latency')
const summaries = []
for (let id = 1; id <= 9; id++) {
  const source = id === 8 ? long : main
  const rows = source.rows.filter((r) => r.q.id === id),
    raw = rows.map((r) => r.q)
  const group = pointer.rows.filter((r) => r.id === id)
  const ack = rows.flatMap((r) => r.ack)
  const pooled = {
    ack: stats(ack.map((a) => a[3])),
    moves: stats(
      ack
        .filter((a) => a[6] === 'move')
        .map((a) => a[4])
        .filter((t) => t >= 0),
    ),
    movement: stats(ack.map((a) => a[4]).filter((t) => t >= 0)),
    worker: stats(rows.flatMap((r) => r.packets.map((p) => p[0]))),
  }
  const byRun = {}
  for (const k of Object.keys(raw[0]))
    if (typeof raw[0][k] === 'number' && k !== 'id') byRun[k] = stats(raw.map((q) => q[k]))
  for (const k of ['package', 'ack', 'movement'])
    byRun[k + 'P95'] = stats(raw.filter((q) => q[k]).map((q) => q[k].p95))
  const windows = stats(raw.map((q) => q.windows.min))
  const under = rows.map((r) => {
    let max = 0,
      begin
    for (const [ms, tick] of r.trace) {
      if (ms - tick / 1.92 > 50) {
        begin ??= ms
        max = Math.max(max, ms - begin)
      } else begin = undefined
    }
    return max
  })
  const limit = [5, 6, 9].includes(id) ? 0.8 : 0.95
  const power = (a) => a.changes === 0 && a.power.every((p) => (p.BatteryStatus ?? p) === 2)
  const mouse = group.length
    ? {
        ack: stats(group.flatMap((q) => q.samples.map((s) => s[1]))),
        movement: stats(group.flatMap((q) => q.samples.map((s) => s[2]))),
        rate: stats(group.map((q) => q.rate)),
        fps: stats(group.map((q) => q.fps)),
        ackRun: stats(group.map((q) => q.ack)),
      }
    : null
  const valid =
    power(source) && rows.length >= 5 && (![1, 3].includes(id) || (power(pointer) && group.length >= 5))
  const pass =
    raw.every((q) => q.safe && q.queue <= 1 && (id !== 8 || q.seconds >= 60)) &&
    !source.errors.length &&
    byRun.rate.median >= limit &&
    byRun.fps.median >= 55 &&
    (id === 9 || pooled.ack?.p95 <= 50) &&
    (!mouse || (mouse.ack.p95 <= 50 && !pointer.errors.length))
  summaries.push({
    id,
    limit,
    byRun,
    pooled,
    mouse,
    windows,
    maxContinuousLagAbove50ms: stats(under),
    status: !valid ? 'BLOCKED' : pass ? 'PASS' : 'FAIL',
  })
}
writeFileSync('results/summary-03e.json', JSON.stringify(summaries, null, 2) + '\n')
console.table(
  summaries.map(
    ({ id, byRun: q, pooled: p, mouse: m, windows: w, maxContinuousLagAbove50ms: l, status }) => [
      id,
      q.rate.median,
      q.fps.median,
      p.ack?.p95,
      p.movement?.p95,
      p.worker.p95,
      m?.ack.p95,
      w.min,
      l.max,
      status,
    ],
  ),
)
