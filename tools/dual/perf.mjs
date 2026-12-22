import { chromium } from 'playwright-core'
import { scenario } from './plans.mjs'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { cpus, totalmem, release } from 'node:os'
import { execFileSync } from 'node:child_process'
const long = process.argv.includes('--long')
const paired = process.argv.includes('--paired')
const file = 'results/perf-' + (long ? 'long-' : paired ? 'paired-' : '') + '03e.json'
const power = () =>
  JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_Battery | Select-Object BatteryStatus,EstimatedChargeRemaining | ConvertTo-Json',
      ],
      { encoding: 'utf8' },
    ),
  )
const viewport = { width: 1366, height: 768 }
const report = {
  viewport,
  sha256: createHash('sha256').update(readFileSync('dist/Rope-Lab-03E.html')).digest('hex'),
  cpu: cpus()[0].model,
  ram: totalmem(),
  os: release(),
  node: process.version,
  start: new Date(),
  power: [power()],
  errors: [],
  rows: [],
}
const browser = await chromium.launch({ channel: 'msedge', headless: true })
report.edge = browser.version()
const page = await browser.newPage({ viewport, offline: true })
page.on('pageerror', (e) => report.errors.push(String(e)))
const save = () => writeFileSync(file, JSON.stringify(report) + '\n')
const stats = (a) => {
  if (!a.length) return null
  a.sort((x, y) => x - y)
  return {
    min: a[0],
    median: a[Math.floor(a.length / 2)],
    p95: a[Math.ceil(a.length * 0.95) - 1],
    max: a.at(-1),
  }
}
const sum = (a) => a.reduce((x, y) => x + y, 0)
async function run(id, warm = false) {
  const scene = id === 1 ? 'hands' : id === 9 ? 'tension' : 'dual'
  if ((await page.inputValue('#scene')) !== scene) await page.selectOption('#scene', scene)
  const plan = scenario(paired ? 3 : id)
  // Counterfactual to P03 on the same straight rope, with identical Right commands.
  const commands = id === 10 ? plan.commands.filter((c) => c.hand === 'Right') : plan.commands
  const end = plan.end
  const data = await page.evaluate(
    async ({ commands, end, id, warm }) => {
      const frame = () => new Promise((r) => requestAnimationFrame(r))
      window.ropeQueue(commands, end)
      const trace = []
      let start = performance.now(),
        first = 0,
        skip = id === 6 ? 4287 : 0,
        angle = 0,
        moving = 0
      let q = window.ropeTiming()
      while (q.ticks < end) {
        await frame()
        q = window.ropeTiming()
        const now = performance.now()
        if (document.querySelector('#status').textContent !== 'Расчёт' || now - start > 120000)
          throw Error(document.querySelector('#note').textContent)
        if (skip) {
          if (q.ticks < skip) continue
          start = now
          first = q.ticks
          skip = 0
        }
        trace.push([now - start, q.ticks - first, q.batches, +q.pending, q.maxDebt])
        if (id === 7 && q.ticks > 500 + angle * 980 && angle < 4)
          document.querySelector('#' + ['top', 'side', 'front', 'three'][angle++]).click()
        if (q.moving) moving++
        if (id === 8 && now - start >= (warm ? 2000 : 60000)) break
      }
      const all = window.ropePackets()
      let count = 0
      const packets = all.filter((p) => (count += p[8]) > first)
      return {
        trace,
        first,
        packets,
        moving,
        ack: window
          .ropeAck()
          .filter((x) => x[1] >= first)
          .map((x) => [
            ...x,
            commands.find((c) => c.tick === x[1])?.goal ? 'move' : x[5] < 0 ? 'release' : 'grab',
          ]),
        done: q.ticks,
        maxDebt: q.maxDebt,
      }
    },
    { commands, end, id, warm },
  )
  if (warm) return
  const { trace, packets, ack } = data
  const [wall, ticks] = trace.at(-1),
    seconds = wall / 1000
  const values = (j) => packets.map((x) => x[j])
  const rates = []
  let last = 0
  for (let i = 0; i < trace.length; i++) {
    const [t, k] = trace[i]
    if (t - trace[last][0] >= 250) {
      rates.push((k - trace[last][1]) / 1.92 / (t - trace[last][0]))
      last = i
    }
  }
  const q = {
    id,
    seconds,
    ticks,
    rate: ticks / 1920 / seconds,
    fps: (trace.length - Number(id === 6)) / seconds,
    package: stats(values(0)),
    ack: stats(ack.map((x) => x[3])),
    movement: stats(ack.map((x) => x[4]).filter((x) => x >= 0)),
    hz: packets.length / seconds,
    lag: seconds - ticks / 1920,
    peakLag: Math.max(...trace.map(([t, k]) => t / 1000 - k / 1920)),
    windows: stats(rates),
    queue: Math.max(...trace.map((x) => x[3])),
    depth: Math.max(...values(9)),
    strain: Math.max(...values(10)),
    speed: Math.max(...values(11)),
    pairs: sum(values(17)),
    floor: sum(values(18)),
    extra: sum(values(19)),
    substeps: sum(values(6)),
    retries: sum(values(7)),
    safe: packets.every(
      (a) =>
        a.every(Number.isFinite) &&
        a[9] <= 0.0003 &&
        a[12] <= 0.003 &&
        a[13] > 0 &&
        a[14] > 0.0075 &&
        a[15] <= a[16],
    ),
    moving: data.moving,
  }
  if (id !== 9 && (!q.speed || !q.movement)) throw Error('No movement')
  report.rows.push({
    q,
    first: data.first,
    trace,
    ack,
    packets: packets.map((p) => [p[0], ...p.slice(6, 9), ...p.slice(17)]),
  })
  console.log(id, q.rate, q.fps, q.ack?.p95, q.safe, q.retries)
  save()
}
try {
  await page.goto(pathToFileURL('dist/Rope-Lab-03E.html').href + '?inspect&test')
  const ids = long ? [8] : paired ? [10, 11] : [1, 2, 3, 4, 5, 6, 7, 9]
  for (const id of ids) await run(id, true)
  for (let j = 0; j < 5; j++) for (const id of j % 2 ? [...ids].reverse() : ids) await run(id)
} finally {
  await browser.close()
  report.power.push(power())
  report.end = new Date()
  const ps =
    "$t=[datetime]::Parse('" +
    report.start.toISOString() +
    "').ToLocalTime(); $e=Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Kernel-Power';Id=105;StartTime=$t} -ErrorAction SilentlyContinue; @($e).Count"
  report.changes = Number(
    execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }),
  )
  save()
}
