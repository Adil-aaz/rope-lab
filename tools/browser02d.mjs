import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
try {
  const viewport = { width: 1366, height: 768 },
    page = await browser.newPage({ viewport }),
    mouse = page.mouse
  const errors = [],
    rows = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.goto(pathToFileURL('dist/Rope-Lab-03E.html').href + '?legacy')
  await page.waitForSelector('#gripState[data-u]')
  // Compare with 02D and 03B on the original material.
  await page.locator('#profile button').filter({ hasText: 'Standard' }).click()
  const state = async () =>
    page
      .locator('#gripState')
      .evaluate((e) => ({ u: +e.dataset.u, p: JSON.parse(e.dataset.position), depth: +e.dataset.depth }))
  const center = async (id) => {
    const q = await page.locator(id).boundingBox()
    return [q.x + q.width / 2, q.y + q.height / 2]
  }
  const wait = async (n) =>
    page.waitForFunction((n) => Number(document.querySelector('#time').dataset.ticks) >= n, n, {
      timeout: 12000,
    })
  const press = async (x, y) => {
    await page.evaluate(() =>
      window.addEventListener('pointerdown', (e) => (window.testPointer = e.pointerId), {
        capture: true,
        once: true,
      }),
    )
    await mouse.move(x, y)
    await mouse.down()
    await page.waitForFunction(() => Number(document.querySelector('#gripState').dataset.u) >= 0, null, {
      timeout: 3000,
    })
  }
  const measure = async (id, x, y) => {
    // Measure synchronous dispatch including conversion from screen to world.
    // The captured pointer already holds the rope. Micro-batches run between frames.
    const stats = await page.evaluate(
      async ({ x, y }) => {
        const times = [],
          frames = [],
          canvas = document.querySelector('#view canvas')
        const pct = (a) => {
          a.sort((a, b) => a - b)
          return { p50: a[Math.ceil(a.length * 0.5) - 1], p95: a[Math.ceil(a.length * 0.95) - 1] }
        }
        const event = new PointerEvent('pointermove', {
          pointerId: window.testPointer,
          clientX: x,
          clientY: y,
          buttons: 1,
          bubbles: true,
          cancelable: true,
        })
        for (let b = 0; b < 60; b++) {
          const t = performance.now()
          for (let j = 0; j < 64; j++) canvas.dispatchEvent(event)
          times.push((performance.now() - t) / 64)
        }
        const ticks = () => Number(document.querySelector('#time').dataset.ticks)
        return new Promise((resolve) => {
          let start = 0,
            prev = 0,
            first = 0
          function frame(t) {
            if (!start) {
              start = t
              first = ticks()
            } else frames.push(t - prev)
            prev = t
            if (t - start < 1500) requestAnimationFrame(frame)
            else
              resolve({
                fps: (frames.length * 1000) / (t - start),
                frameMs: pct(frames),
                handlerMs: pct(times),
                rate: (ticks() - first) / 1.92 / (t - start),
              })
          }
          requestAnimationFrame(frame)
        })
      },
      { x, y },
    )
    const s = await state()
    assert.ok(s.u >= 0 && stats.rate > 0)
    assert.doesNotMatch(await page.locator('#note').innerText(), /остановлен/)
    rows.push({ id, ...stats, ...s })
    console.log(id, stats.fps, s)
  }
  for (const id of ['end', 'middle', 'anchors', 'thread', 'table']) {
    await page.selectOption('#scene', id === 'table' || id === 'thread' ? id : 'hands')
    await page.click('#reset')
    await wait(240)
    if (id === 'anchors') {
      for (const btn of ['pinA', 'pinB']) {
        await page.click('#' + btn)
        assert.equal(await page.locator('#' + btn).getAttribute('aria-pressed'), 'true')
      }
    }
    const mid = id === 'middle' || id === 'anchors'
    const [x, y] = mid ? [510, 395] : await center('#endB')
    await press(x, y)
    const u = (await state()).u
    if (mid) assert.ok(u > 42 && u < 54)
    else assert.equal(u, 96)
    if (id === 'thread') {
      await mouse.wheel(0, -300)
      await mouse.move(723, 440, { steps: 4 })
      await page.waitForTimeout(320)
      await mouse.move(345, 344, { steps: 12 })
      await measure(id, 345, 344)
      const front = await state()
      assert.ok(front.p[2] > 0.03 && Math.abs(front.p[0]) < 0.07)
      await mouse.wheel(0, 600)
      await page.waitForFunction(
        () => JSON.parse(document.querySelector('#gripState').dataset.position)[2] < -0.04,
        null,
        { timeout: 5000 },
      )
      const back = await state()
      assert.ok(
        back.depth > front.depth && Math.abs(back.p[0]) < 0.07 && back.p[1] > 0.18 && back.p[1] < 0.31,
      )
      rows.at(-1).back = back
      await page.screenshot({ path: 'dist/stand-02d.png' })
    } else {
      const xx = x - (mid ? 12 : 80),
        yy = y - (id === 'table' ? 65 : 110)
      await mouse.move(xx, yy, { steps: 10 })
      await measure(id, xx, yy)
      if (id === 'end') {
        assert.ok((await state()).p[1] > 0.08)
        await page.keyboard.press('b')
        assert.equal(await page.locator('#pinB').getAttribute('aria-pressed'), 'true')
        await page.keyboard.press('b')
        assert.equal(await page.locator('#pinB').getAttribute('aria-pressed'), 'false')
      }
      if (id === 'middle') await page.keyboard.press('Escape')
    }
    if (id === 'middle' || id === 'end')
      await page.waitForFunction(() => document.querySelector('#gripState').dataset.u === '-1')
    await mouse.up()
    await page.waitForFunction(() => document.querySelector('#gripState').dataset.u === '-1')
    await page.click('#reset')
    await page.waitForFunction(
      () => document.querySelector('#pinB').getAttribute('aria-pressed') === 'false',
    )
    assert.doesNotMatch(await page.locator('#readings').innerText(), /NaN|Infinity/)
  }
  assert.deepEqual(errors, [])
  writeFileSync(
    'results/interaction-03e.json',
    JSON.stringify({ version: browser.version(), viewport, rows, errors, pass: true }, null, 2) + '\n',
  )
} finally {
  await browser.close()
}
