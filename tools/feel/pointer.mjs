import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const viewport = { width: 1366, height: 768 }
const page = await browser.newPage({ viewport, offline: true })
const ps = (cmd) =>
  execFileSync('powershell.exe', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).trim()
const ac = () => +ps('(Get-CimInstance Win32_Battery).BatteryStatus')
const start = new Date()
const data = { power: [ac()], edge: browser.version(), viewport, errors: [], rows: [] }
page.on('pageerror', (e) => data.errors.push(String(e)))
async function run(version, ms) {
  const id = 3
  await page.goto(
    pathToFileURL(version === 'A' ? 'artifacts/Rope-04A.html' : 'dist/Rope-04B.html').href + '?inspect',
  )
  await page.evaluate(
    (v) => localStorage.setItem('rope.workshop.04a', JSON.stringify({ enabled: v === 'C', done: true })),
    version,
  )
  await page.reload()
  await page.click('#enter')
  if (version === 'C')
    await page.waitForFunction(() => window.ropeAudio().enabled && window.ropeAudio().loaded)
  await page.waitForFunction(() => window.ropeTiming().ticks > 500)
  const point = (i) => page.evaluate((i) => window.ropeSnapshot().points[i], i)
  if (id === 3) {
    await page.mouse.click(...(await point(0)))
    await page.keyboard.press('e')
    await page.waitForFunction(
      () => JSON.parse(window.ropeSnapshot().physics).contact.grip?.state === 'Holding',
    )
  }
  await page.evaluate(() =>
    window.addEventListener('pointerdown', (e) => (window.pid = e.pointerId), {
      capture: true,
      once: true,
    }),
  )
  const [x, y] = await point(96)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.waitForFunction(
    (id) =>
      JSON.parse(window.ropeSnapshot().physics).contact[id === 1 ? 'grip' : 'right']?.state === 'Holding',
    id,
  )
  const result = await page.evaluate(
    async ({ x, y, ms }) => {
      const frame = () => new Promise((r) => requestAnimationFrame(r))
      const target = document.querySelector('#view canvas'),
        samples = []
      let q = window.ropeTiming(),
        ticks = q.ticks,
        frames = 0
      const offset = window.ropePackets().length
      const start = performance.now()
      while (performance.now() - start < ms) {
        const sent = performance.now(),
          originPoint = q.endPoint,
          before = q.events,
          p = samples.length * 0.19
        target.dispatchEvent(
          new PointerEvent('pointermove', {
            pointerId: window.pid,
            buttons: 1,
            clientX: x - 35 + 24 * Math.sin(p),
            clientY: y - 45 + 20 * Math.cos(p),
            bubbles: true,
            cancelable: true,
          }),
        )
        let ack
        while (true) {
          await frame()
          frames++
          q = window.ropeTiming()
          const now = performance.now()
          if (now - sent > 1500) throw Error('No physical response')
          if (q.events > before) {
            ack ??= now - sent
            if (q.endPoint.some((v, k) => v !== originPoint[k])) {
              samples.push([sent - start, ack, now - sent, q.ticks])
              break
            }
          }
        }
      }
      const seconds = (performance.now() - start) / 1000
      return {
        audio: window.ropeAudio?.(),
        packets: window.ropePackets().slice(offset),
        samples,
        seconds,
        rate: (q.ticks - ticks) / 1920 / seconds,
        fps: frames / seconds,
      }
    },
    { x, y, ms },
  )
  await page.mouse.up()
  assert.ok(result.samples.length > 10)
  if (ms < 2000) return
  const summary = (i) => {
    const a = result.samples.map((s) => s[i]).sort((x, y) => x - y)
    return a[Math.ceil(0.95 * a.length) - 1]
  }
  const packets = result.packets
  const sum = (i) => packets.reduce((a, p) => a + p[i], 0)
  data.rows.push({
    version,
    id,
    substeps: sum(6),
    retries: sum(7),
    attempts: sum(8) + sum(7),
    ticks: sum(8),
    ...result,
    ack: summary(1),
    change: summary(2),
  })
  console.log(version, result.rate, result.fps, summary(1), summary(2))
}
try {
  for (const id of ['A', 'B', 'C']) await run(id, 1000)
  for (let j = 0; j < 5; j++)
    for (const id of j % 2 ? ['C', 'B', 'A'] : ['A', 'B', 'C']) await run(id, 2500)
} finally {
  await browser.close()
  data.power.push(ac())
  data.changes = +ps(
    "$t=[datetime]::Parse('" +
      start.toISOString() +
      "').ToLocalTime(); @(Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Kernel-Power';Id=105;StartTime=$t} -ErrorAction SilentlyContinue).Count",
  )
  writeFileSync('results/latency-04b.json', JSON.stringify(data) + '\n')
}
