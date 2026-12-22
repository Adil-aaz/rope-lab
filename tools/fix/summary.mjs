import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const load = (name) => JSON.parse(readFileSync('results/' + name + '-fix.json'))
const repeat = process.argv.includes('--repeat')
const app = load(repeat ? 'repeat-app' : 'app'),
  core = load('core'),
  hash = load('hash'),
  energy = load('energy'),
  edgeEnergy = load('edge-energy'),
  replay = load('replay')
const stats = (a) => {
  assert.ok(a.length && a.every(Number.isFinite))
  const b = [...a].sort((x, y) => x - y)
  return {
    n: a.length,
    min: b[0],
    median: (b[(b.length - 1) >> 1] + b[b.length >> 1]) / 2,
    p95: b[Math.ceil(0.95 * b.length) - 1],
    max: b.at(-1),
  }
}
const sum = (a) => a.reduce((b, x) => b + x, 0)
const names = app.columns
function packetStats(rows) {
  const packets = rows.flatMap((q) => q.packets)
  const out = {}
  for (const [j, name] of names.entries()) out[name] = stats(packets.map((a) => a[j]))
  for (const [name, fn] of Object.entries({
    rate: (q) => q.rate,
    fps: (q) => q.fps,
    wall: (q) => q.seconds,
    lag: (q) => q.seconds - q.ticks / 1920,
    hz: (q) => q.packets.length / q.seconds,
    cpuDraw: (q) => (q.last?.drawMs ?? q.drawMs) - (q.first?.drawMs ?? 0),
    debt: (q) => q.last?.maxDebt ?? q.maxDebt,
    ...Object.fromEntries(
      names.slice(0, 9).map((name, j) => ['total_' + name, (q) => sum(q.packets.map((a) => a[j]))]),
    ),
  }))
    out[name] = stats(rows.map(fn))
  if (rows[0].latency) {
    out.ack = stats(rows.flatMap((q) => q.latency))
    out.response = stats(rows.flatMap((q) => q.response))
  }
  out.safe = packets.every(
    (a) =>
      a.every(Number.isFinite) &&
      a[9] <= 0.0003 &&
      a[12] <= 0.003 &&
      a[13] > 0 &&
      a[14] > 0.0075 &&
      a[15] <= a[16],
  )
  return out
}
const summary = { core: {}, app: {}, physical: {} }
for (const v of 'ABC') {
  const rows = app.rows.filter((r) => r.v === v)
  assert.equal(rows.length, 6)
  summary.app[v] = {}
  for (const scene of ['free', 'm06']) summary.app[v][scene] = packetStats(rows.map((q) => q[scene]))
  for (const name of ['cpuBusy', 'heap', 'endHeap', 'free'])
    summary.app[v][name === 'free' ? 'freeRAM' : name] = stats(rows.map((q) => q.meta[name]))
  for (const q of core.rows.filter((q) => q.v === v)) {
    const key = 'B0' + q.id + '_' + q.n
    if (summary.core[key]?.[v]) continue
    const values = core.rows.filter((x) => x.id === q.id && q.n === x.n && x.v === v)
    assert.equal(values.length, 6)
    ;(summary.core[key] ??= {})[v] = stats(values.map((x) => x.ms))
  }
}
const B = summary.app.B
if (repeat) {
  assert.equal(app.rows.map((q) => q.v).join(''), 'ABCCBA'.repeat(3))
  assert.deepEqual(app.errors, [])
  summary.speedupCB = summary.app.C.m06.rate.median / B.m06.rate.median
  writeFileSync(
    'results/repeat-summary-fix.json',
    JSON.stringify({ app: summary.app, speedupCB: summary.speedupCB }, null, 2) + '\n',
  )
  process.exit(0)
}
const long = app.long
const logs = Object.values(replay.logs)
const offline = load('offline-replay'),
  tests = load('tests'),
  legacy = load('regression')
assert.equal(core.rows.length, 209)
assert.equal(hash.rows.length, 6)
assert.equal(app.rows.map((q) => q.v).join(''), 'ABCCBA'.repeat(3))
const packets = [...app.rows.flatMap((q) => [...q.free.packets, ...q.m06.packets]), ...long.packets]
const physical = [...hash.rows, ...core.rows]
const finite =
  packets.every((a) => a.every(Number.isFinite)) &&
  physical.every((q) =>
    [q.speed, q.depth, q.strain, q.min, q.bound, q.excess, q.travel].every(Number.isFinite),
  )
const depth = packets.every((a) => a[9] <= 0.0003) && physical.every((q) => q.depth <= 0.0003)
const separated =
  packets.every((a) => a[13] > 0 && a[12] <= 0.003 && a[14] > 0.0075) &&
  physical.every((q) => q.bound > 0 && q.travel <= 0.003 && q.min > 0.72 / q.n)
const stable = physical.every((q) => q.safe) && packets.every((a) => a[15] <= a[16]) && !app.errors.length
const match = physical.every((q) => q.match) && core.rows.every((q) => q.repeat)
const status = {
  P01: B.free.rate.median >= 0.95,
  P02: B.m06.rate.median >= 0.8,
  P03: Math.min(B.free.rate.median, B.m06.rate.median) >= 1,
  P04: Math.min(B.free.fps.median, B.m06.fps.median) >= 55,
  P05: B.free.ack.p95 <= 50,
  P06: Math.max(B.free.debt.max, B.m06.debt.max) <= 0.1,
  P07:
    long.seconds >= 60 &&
    !app.errors.length &&
    long.samples.every((q, i) => q.ticks > (long.samples[i - 1]?.ticks ?? 0)),
  S01: depth,
  S02: separated,
  S03: finite,
  S04: stable,
  S05: depth && separated && finite && stable && match,
  ...Object.fromEntries(['D01', 'D02', 'D03', 'D04'].map((k) => [k, logs.every((q) => q[k])])),
  E01: energy.E1 === 'PASS' && edgeEnergy.E1 === 'PASS',
  E02: energy.E2 === 'PASS' && edgeEnergy.E2 === 'PASS',
  R01: tests.runs[0].status === 'PASS',
  R02: tests.runs[1].status === 'PASS',
  R03: legacy.length === 8 && legacy.every((q) => q.status === 'PASS'),
}
status.D01 &&= offline.rows.length === 2 && offline.rows.every((q) => q.exactEdge)
status.D02 &&= offline.rows.length === 2 && offline.rows.every((q) => q.ok)
summary.status = Object.fromEntries(Object.entries(status).map(([k, v]) => [k, v ? 'PASS' : 'FAIL']))
summary.speedupCB = summary.app.C.m06.rate.median / B.m06.rate.median
summary.physical = {
  hashMatch: hash.rows.every((q) => q.match),
  matches: core.rows.every((q) => q.match && q.repeat),
  worstDepth: Math.max(...hash.rows.map((q) => q.depth)),
  worstStrain: Math.max(...hash.rows.map((q) => q.strain)),
  long: packetStats([
    {
      ...long.samples.at(-1),
      seconds: long.seconds,
      rate: long.samples.at(-1).ticks / 1920 / long.seconds,
      fps: 0,
      packets: long.packets,
    },
  ]),
}
delete summary.physical.long.fps
writeFileSync('results/summary-fix.json', JSON.stringify(summary, null, 2) + '\n')
console.log(summary.status, summary.speedupCB)
