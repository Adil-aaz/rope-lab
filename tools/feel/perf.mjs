import { chromium } from 'playwright-core'
import { compile, motion } from '../dual/plans.mjs'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
const long = process.argv.includes('--long')
const quick = process.argv.includes('--quick')
import { trial } from './plans.mjs'
const file = quick ? 'dist/probe.json' : 'results/perf-' + (long ? 'long-' : '') + '04b.json'
const paths = { A: 'artifacts/Rope-04A.html', B: 'dist/Rope-04B.html', C: 'dist/Rope-04B.html' }
let version, quality
const power = () =>
  JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_Battery | Select-Object BatteryStatus | ConvertTo-Json',
      ],
      { encoding: 'utf8' },
    ),
  )
const viewport = { width: 1366, height: 768 }
const report = {
  viewport,
  sha256: Object.fromEntries(
    Object.entries(paths).map(([k, f]) => [k, createHash('sha256').update(readFileSync(f)).digest('hex')]),
  ),
  node: process.version,

  power: [power()],
  errors: [],
  rows: [],
}
const start = new Date()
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
  await page.evaluate((id) => {
    const el = document.getElementById('scene'),
      mode = id === 'M06' ? 'tension' : 'dual'
    if (el.value !== mode) {
      el.value = mode
      el.dispatchEvent(new Event('change'))
    }
  }, id)
  const { commands, end } =
    id === 8
      ? compile([
          [48, 'L', 0],
          [48, 'R', 96],
          [250, 'L', -712, 70, 0],
          [250, 'R', 712, 70, 0],
          ...motion(5900),
        ])
      : trial(id)
  const data = await page.evaluate(
    async ({ commands, end, id, warm }) => {
      const frame = () => new Promise((r) => requestAnimationFrame(r))
      const gl = document.querySelector('#view canvas').getContext('webgl2')
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
      const gpu = [],
        pending = []
      let active = false
      const old = gl.clear
      if (ext)
        gl.clear = function (mask) {
          if (!active && pending.length < 16) {
            const query = gl.createQuery()
            gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
            pending.push(query)
            active = true
            queueMicrotask(() => {
              gl.endQuery(ext.TIME_ELAPSED_EXT)
              active = false
            })
          }
          old.call(gl, mask)
        }
      await frame()
      window.ropeQueue(commands, end)
      const trace = []
      let start = performance.now(),
        first = 0,
        skip = id === 6 ? 4287 : 0,
        drawStart = 0,
        moving = 0
      let q = window.ropeTiming()
      while (q.ticks < end) {
        await frame()

        if (ext) {
          const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT)
          if (disjoint) pending.splice(0).forEach((q) => gl.deleteQuery(q))
          while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
            const query = pending.shift()
            if (!disjoint && !skip) gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6)
            gl.deleteQuery(query)
          }
        }
        q = window.ropeTiming()
        const now = performance.now()
        if (document.querySelector('#status').textContent !== 'Расчёт' || now - start > 350000)
          throw Error(document.querySelector('#note').textContent)
        if (skip) {
          if (q.ticks < skip) continue
          start = now
          first = q.ticks
          drawStart = q.drawMs
          skip = 0
        }
        trace.push([
          now - start,
          q.ticks - first,
          q.batches,
          +q.pending,
          q.maxDebt,
          q.drawMs - drawStart,
          trace.length % 30 === 0 ? performance.memory?.usedJSHeapSize : null,
        ])
        if (q.moving) moving++
        if (id === 8 && now - start >= (warm ? 2000 : 300000)) break
      }
      if (ext) {
        gl.clear = old
        pending.forEach((x) => gl.deleteQuery(x))
      }
      const all = window.ropePackets()
      let count = 0
      const packets = all.filter((p) => (count += p[8]) > first)
      return {
        trace,
        audio: window.ropeAudio?.(),
        state: window.ropeBytes?.(),
        mat: window.ropeLog().initial.material,
        gpu,
        timer: !!ext,
        commandLog: window.ropeLog().events,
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
    version,
    quality,
    id,
    audio: data.audio,
    mat: data.mat,
    state: data.state ? createHash('sha256').update(Buffer.from(data.state)).digest('hex') : null,
    commands: createHash('sha256').update(JSON.stringify(data.commandLog)).digest('hex'),
    seconds,
    ticks,
    rate: ticks / 1920 / seconds,
    fps: (trace.length - Number(id === 6)) / seconds,
    frame: stats(trace.slice(1).map((x, i) => x[0] - trace[i][0])),
    render: stats(trace.slice(1).map((x, i) => x[5] - trace[i][5])),
    heapMiB: stats(trace.filter((x) => x[6]).map((x) => x[6] / 1048576)),
    gpu: stats([...data.gpu]),
    timer: data.timer,
    cpuTotal: sum(values(0)),
    cpuPerTick: sum(values(0)) / ticks,
    workerTotal: sum(values(2)),
    worker: stats(values(2)),
    attempts: ticks + sum(values(7)),
    rejectionRate: sum(values(7)) / (ticks + sum(values(7))),
    package: stats(values(0)),
    ack: stats(ack.map((x) => x[3])),
    movement: stats(
      ack
        .filter((x) => x[6] === 'move')
        .map((x) => x[4])
        .filter((x) => x >= 0),
    ),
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
  if (sum(values(8)) !== ticks) throw Error('Packet coverage ' + sum(values(8)) + ' of ' + ticks)
  if (
    version !== 'A' &&
    (q.mat.revision !== 401 || q.audio.error || !!q.audio.enabled !== (version === 'C'))
  )
    throw Error(JSON.stringify([q.mat, q.audio]))
  if (id !== 'M06' && (!q.speed || !q.movement)) throw Error('No movement')
  report.rows.push({
    q,
    first: data.first,
    trace,
    ack,
    gpu: data.gpu,
    packets,
  })
  console.log(version, quality, id, q.rate, q.fps, q.ack?.p95, q.safe, q.retries, q.render.median, q.timer)
  save()
}
try {
  const batch = async (ver, q, ids, n) => {
    version = ver
    quality = q
    await page.goto(pathToFileURL(paths[ver]).href + '?inspect&test')
    await page.evaluate(
      (ver) =>
        localStorage.setItem('rope.workshop.04a', JSON.stringify({ enabled: ver === 'C', done: true })),
      ver,
    )
    await page.reload()
    await page.click('#enter')
    if (ver === 'C')
      await page.waitForFunction(() => window.ropeAudio().loaded && window.ropeAudio().enabled)
    await page.waitForFunction(() => window.ropeTiming().ticks > 600)
    for (const id of ids) await run(id, true)
    for (let j = 0; j < n; j++) for (const id of j % 2 ? [...ids].reverse() : ids) await run(id)
  }
  if (long) await batch('C', 'Medium', [8], 1)
  else
    for (const ver of quick ? ['C'] : ['A', 'B', 'C'])
      await batch(ver, 'Medium', [1, 3, 4, 'tension', 5, 6, 'M06', 'pull', 'loosen'], quick ? 1 : 5)
} finally {
  await browser.close()
  report.power.push(power())
  report.durationMs = Date.now() - start
  const ps =
    "$t=[datetime]::Parse('" +
    start.toISOString() +
    "').ToLocalTime(); $e=Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Kernel-Power';Id=105;StartTime=$t} -ErrorAction SilentlyContinue; @($e).Count"
  report.changes = Number(
    execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }),
  )
  save()
}
