import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { replay } from '../src/physics/session.ts'
import { stats } from './replay03b.mjs'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
const viewport = { width: 1366, height: 768 }
const page = await browser.newPage({ viewport })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
const snapshot = () => page.evaluate(() => window.ropeSnapshot())
const ticks = (n) => page.waitForFunction((n) => window.ropeTiming().ticks >= n, n)
const pause = async () => {
  if ((await page.innerText('#status')) === 'Расчёт') await page.click('#play')
}
async function verify(id) {
  await pause()
  const state = JSON.parse((await snapshot()).physics)
  const download = page.waitForEvent('download')
  await page.click('#recording')
  const log = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  assert.equal(log.end, state.r.ticks)
  const edge = await page.evaluate((log) => window.ropeReplay(log), log)
  const compare = (r) => {
    assert.equal(r.ticks, log.end)
    const delta = (key) => Math.max(...r[key].map((v, i) => Math.abs(v - state.r[key][i])))
    const x = delta('x'),
      v = delta('v')
    return { x, v, status: x < 1e-9 && v < 1e-8 ? 'PASS' : 'FAIL' }
  }
  const result = {
    id,
    ticks: log.end,
    commands: log.events.length,
    worker: compare(edge),
    node: compare(replay(log).r),
  }
  console.log(result)
  assert.equal(result.worker.status, 'PASS')
  writeFileSync('results/input-' + id + '-03e.json', JSON.stringify(log) + '\n')
  return result
}
try {
  await page.goto(pathToFileURL('dist/Rope-Lab-03E.html').href + '?legacy&inspect')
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
        canvas = document.querySelector('#view canvas')
      let frames = 0,
        last = 0,
        cmd = 0,
        q = first
      while (performance.now() - start < 3500) {
        if (!last) {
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
        if (last && q.events > cmd) {
          latency.push(performance.now() - last)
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
      }
    },
    { x, y },
  )
  assert.ok(free.latency.length >= 10)
  free.commands = free.latency.length
  free.latency = stats(free.latency)
  console.log(free)
  await page.mouse.up()
  await page.click('#pinA')
  await page.selectOption('#friction', '.65,.5')
  await page.waitForTimeout(180)
  await pause()
  const before = await page.evaluate(() => window.ropeTiming().ticks)
  await page.waitForTimeout(100)
  assert.equal(await page.evaluate(() => window.ropeTiming().ticks), before)
  await page.click('#step')
  await ticks(before + 1)
  assert.equal(await page.evaluate(() => window.ropeTiming().ticks), before + 1)
  const hand = await verify('hands')
  await page.selectOption('#friction', '.4,.3')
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
  console.log(m06)
  assert.ok(!m06.reset && m06.movingFrames > 1 && m06.progress > 0 && m06.angle === 'top')
  await page.click('#unload')
  await page.waitForTimeout(200)
  const tension = await verify('tension')
  await page.screenshot({ path: 'dist/worker-03d.png' })
  assert.deepEqual(errors, [])
  const report = {
    version: browser.version(),
    viewport,
    free,
    m06,
    hand,
    tension,
    errors,
    P2: 'PASS',
    P3free: free.rate >= 0.95 ? 'PASS' : 'FAIL',
    P3load: m06.rate >= 0.8 ? 'PASS' : 'FAIL',
  }
  writeFileSync('results/browser-03d-03e.json', JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser.close()
}
