import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const viewport = { width: 1366, height: 768 }
const page = await browser.newPage({ viewport, offline: true })
const data = { viewport, errors: [], rows: [] }
page.on('pageerror', (e) => data.errors.push(String(e)))
async function run(version, ms) {
  const id = 3
  await page.goto(
    pathToFileURL(version === 'A' ? 'artifacts/Rope-04A.html' : 'dist/Rope-04D.html').href + '?inspect',
  )
  await page.evaluate(
    (v) => localStorage.setItem('rope.workshop.04a', JSON.stringify({ enabled: true, done: true })),
    version,
  )
  await page.reload()
  if (version === 'A') await page.click('#enter')
  else {
    await page.click(version === 'B' ? '#tasks' : '#train')
    await page.click('#K01')
  }
  if (version === 'C')
    await page.waitForFunction(() => window.ropeAudio().enabled && window.ropeAudio().loaded)
  await page.waitForFunction(() => window.ropeTiming().ticks > 500)
  const point = (i) => page.evaluate((i) => window.ropeSnapshot().points[i], i)
  if (id === 3) {
    await page.mouse.click(...(await point(version === 'A' ? 0 : 15)))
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
    samples: result.samples,
    rate: result.rate,
    fps: result.fps,
    ack: summary(1),
    change: summary(2),
  })
  console.log(version, result.rate, result.fps, summary(1), summary(2))
}
try {
  for (const version of ['A', 'B', 'C']) await run(version, 3800)
} finally {
  await browser.close()
  writeFileSync('results/04D/pointer.json', JSON.stringify(data))
}
