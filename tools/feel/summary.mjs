import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
const file = (k) => 'results/' + k + '-04b.json',
  read = (k) => (existsSync(file(k)) ? JSON.parse(readFileSync(file(k))) : null)
const perf = read('perf'),
  long = read('perf-long'),
  pointer = read('latency')
const p = (a, q = 0.95) => (a.length ? a.slice().sort((x, y) => x - y)[Math.ceil(a.length * q) - 1] : null)
const hi = (a, f) => Math.max(...a.map(f))
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const sha = hash('artifacts/Rope-04B.html')
const versions = ['A', 'B', 'C']
const ids = [1, 3, 4, 'tension', 5, 6, 'M06', 'pull', 'loosen']
const data = []
for (const id of ids) {
  const row = { id }
  for (const v of versions) {
    const a = perf.rows.filter((x) => x.q.version === v && x.q.id === id)
    if (!a.length) continue
    const median = (f) =>
      p(
        a.map((x) => f(x.q)),
        0.5,
      )
    const ack = a.flatMap((x) => x.ack),
      tick = a[0].q
    const events = pointer?.rows.filter((x) => x.version === v).flatMap((x) => x.samples)
    row[v] = {
      runs: a.length,
      rate: median((q) => q.rate),
      fps: median((q) => q.fps),
      frame: p(a.flatMap((x) => x.trace.slice(1).map((t, k) => t[0] - x.trace[k][0]))),
      ack: p(ack.map((x) => x[3])),
      move: p(ack.filter((x) => x[6] === 'move' && x[4] >= 0).map((x) => x[4])),
      worker: median((q) => q.cpuPerTick * 1000),
      msPerSecond: median((q) => (1000 * q.cpuTotal) / 1000 / q.seconds),
      queue: hi(a, (x) => x.q.queue),
      heap: hi(a, (x) => x.q.heapMiB?.max || 0),
      rejectionRate: median((q) => q.rejectionRate),
      depth: hi(a, (x) => x.q.depth),
      safe: a.every((x) => x.q.safe),
      mat: tick.mat,
      ...(id === 3 && events
        ? { pointerAck: p(events.map((x) => x[1])), pointerChange: p(events.map((x) => x[2])) }
        : {}),
      ...(v === 'C'
        ? {
            maxVoices: hi(a, (x) => x.q.audio.maxVoices),
            drops: hi(a, (x) => x.q.audio.dropped),
            peak: hi(a, (x) => x.q.audio.peak),
            audioMs: median((q) => q.audio.avgMs),
            maxAudioMs: hi(a, (x) => x.q.audio.worstMs),
          }
        : {}),
    }
  }
  if (row.C && row.B) {
    const rows = perf.rows.filter((x) => x.q.version !== 'A' && x.q.id === id)
    row.same =
      rows.length === 10 &&
      rows.every((x) => x.q.state && x.q.state === rows[0].q.state && x.q.commands === rows[0].q.commands)
    row.cost = 1 - row.C.rate / row.B.rate
  }
  data.push(row)
}
const ready = perf.rows.length === 135 && long?.rows.length === 1 && pointer?.rows.length === 15
const q = long?.rows[0]?.q
const runs = [perf, long, pointer]
const valid =
  ready &&
  runs.every(
    (x) =>
      x.power.length === 2 &&
      x.power.every((x) => (x.BatteryStatus ?? x) === 2) &&
      x.changes === 0 &&
      !x.errors.length,
  ) &&
  [perf, long].every(
    (x) => x.sha256.B === sha && x.sha256.C === sha && x.sha256.A === hash('artifacts/Rope-04A.html'),
  )
const tests = valid
  ? {
      P01: data.every((x) => x.C.fps >= 55) && q.fps >= 55,
      P02: data.slice(0, 4).every((x) => x.C.rate >= 0.95),
      P03: data.slice(4).every((x) => x.C.rate >= 0.8),
      P04:
        data.every((x) => x.C.ack == null || x.C.ack <= 50) &&
        data[1].C.pointerAck <= 50 &&
        q.ack.p95 <= 50,
      P05: data.every((x) => x.cost <= 0.05),
      P06:
        q.seconds >= 300 &&
        q.safe &&
        q.queue <= 1 &&
        q.audio.enabled &&
        q.audio.loaded &&
        q.audio.shots > 0 &&
        !q.audio.error &&
        q.audio.maxVoices <= 24 &&
        data.every((x) => x.C.queue <= 1 && x.C.safe),
      A15: data.every((x) => x.same),
    }
  : null
console.table(
  data.map((x) => [
    x.id,
    ...versions.map((k) => x[k]?.rate.toFixed(4)),
    x.C?.ack?.toFixed(2),
    x.C?.fps.toFixed(2),
    x.cost?.toFixed(4),
    x.same,
  ]),
)
console.log({ ready, valid, tests })
if (ready)
  writeFileSync(file('summary'), JSON.stringify({ sha, valid, tests, data, long: q }, null, 2) + '\n')
