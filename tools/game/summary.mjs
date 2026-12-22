import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const read = (name) => JSON.parse(readFileSync('results/' + name + '-04a.json'))
const sum = (a) => a.reduce((s, q) => s + q, 0)
const quant = (a, p = 0.5) =>
  a.length ? a.slice().sort((x, y) => x - y)[Math.ceil(p * a.length) - 1] : null
const p95 = (a) => quant(a, 0.95)
const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex')
const inputs = ['perf', 'perf-long', 'perf-modes', 'latency']
const out = { sha256: hash('dist/Rope-04A.html'), sessions: {}, measurements: [], pointer: [] }
const commands = {}
const counts = (rows) => {
  const total = (k) => sum(rows.map((r) => r[k]))
  const attempts = total('attempts'),
    retries = total('retries'),
    ticks = total('ticks'),
    simSeconds = ticks / 1920
  assert.equal(attempts, ticks + retries)
  return {
    seconds: total('seconds'),
    simSeconds,
    ticks,
    substeps: total('substeps'),
    attempts,
    retries,
    rejectedFraction: retries / attempts,
    retriesPerSimSecond: retries / simSeconds,
  }
}
for (const input of inputs) {
  const { rows, sha256, power, changes, errors, edge, viewport } = read(input)
  const ac = power.length === 2 && power.every((p) => (p.BatteryStatus ?? p) === 2) && changes === 0
  out.sessions[input] = { power, changes, ac, errors, edge, viewport }
  if (sha256) {
    assert.equal(sha256['03E'], hash('artifacts/Rope-Lab-03E.html'))
    assert.equal(sha256['04A'], out.sha256)
  }
  for (const group of Object.values(
    Object.groupBy(rows, (x) => (x.q ? [x.q.version, x.q.quality, x.q.id].join('-') : x.version)),
  )) {
    const items = group.map((r) => r.q ?? r),
      { version, id, quality } = items[0]
    const distribution = (k) => items.map((q) => q[k])
    const item = {
      version,
      id,
      n: items.length,
      ...counts(items),
      rate: quant(distribution('rate')),
      minRate: Math.min(...distribution('rate')),
      fps: quant(distribution('fps')),
      minFPS: Math.min(...distribution('fps')),
    }
    assert.equal(group.length, id === 8 ? 1 : 5)
    if (input === 'latency') {
      const samples = items.flatMap((x) => x.samples)
      item.commands = samples.length
      item.ack95 = p95(samples.map((s) => s[1]))
      item.change95 = p95(samples.map((s) => s[2]))
      out.pointer.push(item)
      continue
    }
    const ack = group.flatMap((x) => x.ack)
    const frames = group.flatMap((x) => x.trace.slice(1).map((v, i) => v[0] - x.trace[i][0]))
    const draw = group.flatMap((x) => x.trace.slice(1).map((v, i) => v[5] - x.trace[i][5]))
    const heap = group.flatMap((x) =>
      x.trace
        .map((v) => v[6])
        .filter(Number.isFinite)
        .map((n) => n / 1048576),
    )
    const gpu = group.flatMap((x) => x.gpu)
    const packets = group.flatMap((x) => x.packets)
    const timings = (values) => ({
      n: values.length,
      p50: quant(values),
      p95: p95(values),
      max: values.length ? Math.max(...values) : null,
    })
    Object.assign(item, {
      quality: version === '03E' ? 'lab' : quality,
      ack: timings(ack.map((x) => x[3])),
      move: timings(ack.filter((x) => x[6] === 'move' && x[4] >= 0).map((x) => x[4])),
      draw: timings(draw),
      gpu: timings(gpu),
      frame: timings(frames),
      heapMiB: { ...timings(heap), first: heap[0], last: heap.at(-1) },
      worker: timings(packets.map((p) => p[2])),
      cpu: timings(packets.map((p) => p[0])),
      cpuUs: (1000 * sum(distribution('cpuTotal'))) / item.ticks,
      workerUs: (1000 * sum(distribution('workerTotal'))) / item.ticks,
      hz: quant(distribution('hz')),
      queue: Math.max(...distribution('queue')),
      peakLag: Math.max(...distribution('peakLag')),
      safe: distribution('safe').every(Boolean),
      depth: Math.max(...distribution('depth')),
      strain: Math.max(...distribution('strain')),
      pairs: sum(distribution('pairs')),
    })
    const hashes = [...new Set(distribution('commands'))]
    assert.equal(hashes.length, 1)
    commands[id] ??= hashes[0]
    assert.equal(hashes[0], commands[id])
    if (id === 8) {
      const a = group[0].trace
      item.minutes = []
      let s = 0,
        t = 0,
        j = 0
      for (let i = 0; i < a.length; i++) {
        const [time, tick] = a[i]
        if (time < 60000 * (1 + item.minutes.length) && i !== a.length - 1) continue
        item.minutes.push({
          seconds: (time - s) / 1000,
          rate: (tick - t) / 1.92 / (time - s),
          fps: ((i + 1 - j) * 1000) / (time - s),
        })
        s = time
        t = tick
        j = i + 1
      }
    }
    out.measurements.push(item)
  }
}
assert.equal(out.measurements.length, 9)
assert.equal(out.pointer.length, 2)
out.commands = commands
const primary = out.measurements.filter((r) => r.version === '04A' && r.quality === 'Medium')
const pass =
  primary.every(
    (r) =>
      r.safe &&
      r.fps >= 55 &&
      r.rate >= ([5, 6].includes(r.id) ? 0.8 : 0.95) &&
      r.ack.p95 <= 50 &&
      r.queue <= 1 &&
      (r.id !== 8 || r.seconds >= 300),
  ) && out.pointer.filter((x) => x.version === '04A').every((r) => r.ack95 <= 50)
out.P06 = Object.values(out.sessions).some((x) => x.errors.length)
  ? 'FAIL'
  : Object.values(out.sessions).some((x) => !x.ac)
    ? 'BLOCKED'
    : pass
      ? 'PASS'
      : 'FAIL'
writeFileSync('results/summary-04a.json', JSON.stringify(out, null, 2) + '\n')
console.table(
  out.measurements.map((r) => [
    r.version,
    r.quality,
    r.id,
    r.fps,
    r.rate,
    r.ack.p95,
    r.move.p95,
    r.queue,
    r.retries,
    r.safe,
  ]),
)
console.log(out.P06)
