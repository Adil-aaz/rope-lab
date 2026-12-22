import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { cpus, freemem } from 'node:os'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const viewport = { width: 1366, height: 768 }
const report = {
  edge: browser.version(),
  node: process.version,
  viewport,
  errors: [],
  rows: [],
  columns: [
    'compute',
    'outbound',
    'worker',
    'copy',
    'return',
    'commit',
    'substeps',
    'retries',
    'ticks',
    'depth',
    'strain',
    'peakSpeed',
    'travel',
    'bound',
    'min',
    'excess',
    'limit',
  ],
}
const repeat = process.argv.includes('--repeat')
const save = () =>
  writeFileSync(
    repeat ? 'results/repeat-app-fix.json' : 'results/app-fix.json',
    JSON.stringify(report) + '\n',
  )
const cpu = () =>
  cpus().reduce(
    ([idle, total], { times: t }) => [idle + t.idle, total + Object.values(t).reduce((a, b) => a + b, 0)],
    [0, 0],
  )
async function run(v, warm = false, long = false) {
  const page = await browser.newPage({ viewport })
  page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => report.errors.push(String(e)))
  const before = cpu()
  const snapshot = () => page.evaluate(() => window.ropeSnapshot())
  const ticks = (n) => page.waitForFunction((n) => window.ropeTiming().ticks >= n, n)
  const file = v === 'B' ? 'dist/' : 'dist/fix-' + v + '/dist/'
  await page.goto(pathToFileURL(file + 'Rope-Lab-03D-FIX.html').href + '?inspect')
  const meta = await page.evaluate(() => {
    const gl = document.querySelector('#view canvas').getContext('webgl2')
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'UNKNOWN',
      speed: document.querySelector('#speed').value,
      heap: performance.memory?.usedJSHeapSize,
    }
  })
  const packets = () => page.evaluate(() => window.ropePackets())
  if (warm) {
    await ticks(400)
    await page.selectOption('#scene', 'tension')
    await ticks(900)
    await page.close()
    return
  }
  if (long) {
    await page.selectOption('#scene', 'tension')
    const start = Date.now(),
      samples = []
    while (Date.now() - start < 60000) {
      await page.waitForTimeout(5000)
      samples.push(
        await page.evaluate(() => ({
          ...window.ropeTiming(),
          heap: performance.memory?.usedJSHeapSize,
          status: document.querySelector('#status').textContent,
        })),
      )
    }
    report.long = { seconds: (Date.now() - start) / 1000, samples, packets: await packets() }
    save()
    await page.close()
    return
  }
  await ticks(350)
  await page.evaluate(() =>
    window.addEventListener('pointerdown', (e) => (window.pid = e.pointerId), {
      capture: true,
      once: true,
    }),
  )
  const [x, y] = (await snapshot()).points.at(-1)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.waitForFunction(() => window.ropeSnapshot().goal && window.ropeTiming().events > 1)
  const free = await page.evaluate(
    async ({ x, y }) => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
      const start = performance.now(),
        first = window.ropeTiming(),
        latency = [],
        response = [],
        canvas = document.querySelector('#view canvas')
      let point,
        frames = 0,
        last = 0,
        cmd = 0,
        q = first
      while (performance.now() - start < 3500) {
        if (!last) {
          point = q.endPoint
          cmd = q.events
          last = performance.now()
          const phase = latency.length * 0.19
          canvas.dispatchEvent(
            new PointerEvent('pointermove', {
              pointerId: window.pid,
              buttons: 1,
              clientX: x - 35 + 24 * Math.sin(phase),
              clientY: y - 45 + 20 * Math.cos(phase),
              bubbles: true,
              cancelable: true,
            }),
          )
        }
        await frame()
        frames++
        q = window.ropeTiming()
        if (last && q.events > cmd && response.length === latency.length) {
          latency.push(performance.now() - last)
        }
        if (last && latency.length > response.length && q.endPoint.some((x, i) => x !== point[i])) {
          response.push(performance.now() - last)
          last = 0
        }
      }
      const seconds = (performance.now() - start) / 1000
      return {
        seconds,
        ticks: q.ticks - first.ticks,
        rate: (q.ticks - first.ticks) / 1920 / seconds,
        fps: frames / seconds,
        latency,
        response,
        first,
        last: q,
      }
    },
    { x, y },
  )
  assert.ok(free.latency.length >= 10)
  free.commands = free.latency.length

  free.packets = (await packets()).slice(free.first.batches, free.last.batches)
  await page.mouse.up()
  await page.selectOption('#scene', 'tension')
  await page.waitForFunction(() => window.ropeTiming().pending)
  const m06 = await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const start = performance.now()
    document.querySelector('#reset').click()
    const reset = window.ropeTiming().ticks
    let frames = 0,
      moving = 0,
      clicked = false,
      first = 0,
      last = 0
    while (window.ropeTiming().ticks < 3840) {
      await frame()
      frames++
      const q = window.ropeTiming()
      if (!clicked && q.ticks > 800) {
        document.querySelector('#top').click()
        clicked = true
        first = q.ticks
      }
      if (q.moving) {
        moving++
        last = q.ticks
      }
      if (performance.now() - start > 60000) throw Error('M06 timeout')
    }
    const seconds = (performance.now() - start) / 1000
    return {
      reset,
      seconds,
      fps: frames / seconds,
      rate: 2 / seconds,
      movingFrames: moving,
      progress: last - first,
      angle: document.querySelector('#cameraPanel').dataset.angle,
      ...window.ropeTiming(),
    }
  })

  assert.ok(!m06.reset && m06.movingFrames > 1 && m06.progress > 0 && m06.angle === 'top')

  m06.packets = (await packets()).slice(0, m06.batches)
  meta.endHeap = await page.evaluate(() => performance.memory?.usedJSHeapSize)
  const after = cpu()
  meta.cpuBusy = 1 - (after[0] - before[0]) / (after[1] - before[1])
  meta.free = freemem()
  report.rows.push({ v, meta, free, m06, end: new Date().toISOString() })
  save()
  console.log(v, report.rows.length, free.rate, m06.rate, free.fps, m06.fps)
  await page.close()
}
try {
  for (const v of 'ABC') await run(v, true)
  for (const v of 'ABCCBA'.repeat(3)) await run(v)
  if (!repeat) await run('B', false, true)
  assert.deepEqual(report.errors, [])
} finally {
  save()
  await browser.close()
}
