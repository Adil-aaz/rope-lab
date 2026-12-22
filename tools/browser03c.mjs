import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { restore } from '../src/physics/replay.ts'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = [],
  layout = [],
  runs = [],
  profiles = []
page.on('pageerror', (e) => errors.push(String(e)))
const state = () => page.evaluate(() => JSON.parse(window.ropeSnapshot().physics))
const pause = async () => {
  if ((await page.innerText('#status')) === 'Расчёт') await page.click('#play')
}
const waitTicks = (n) =>
  page.waitForFunction((n) => Number(document.querySelector('#time').dataset.ticks) >= n, n, {
    timeout: 60000,
  })
const rate = () =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        let start,
          first,
          count = 0
        function frame(now) {
          const ticks = +document.querySelector('#time').dataset.ticks
          if (!start) {
            start = now
            first = ticks
          } else count++
          if (now - start >= 1400)
            resolve({ fps: (count * 1000) / (now - start), rate: (ticks - first) / 1.92 / (now - start) })
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
  )
try {
  await page.goto(pathToFileURL('dist/Rope-Lab-03E.html').href + '?legacy&inspect')
  await waitTicks(96)
  await pause()
  assert.equal((await state()).r.mat.EI, 1e-5)
  for (const width of [1366, 936, 393, 320]) {
    await page.setViewportSize({ width, height: 768 })
    await page.waitForTimeout(120)
    const info = await page.evaluate(() => {
      const a = document.querySelector('#view canvas').getBoundingClientRect()
      const buttons = [...document.querySelectorAll('#cameraPanel button')].map((b) =>
        b.getBoundingClientRect(),
      )
      return {
        width: innerWidth,
        visible:
          buttons.length === 7 &&
          buttons.every(
            (b) =>
              b.top >= 0 &&
              b.bottom <= a.top + 0.1 &&
              b.left >= 0 &&
              b.right <= innerWidth + 0.1 &&
              b.height >= 30,
          ),
        overflow: document.body.scrollWidth - innerWidth,
      }
    })
    layout.push(info)
    console.log(info)
    if (width === 393) await page.screenshot({ path: 'dist/phone-03c.png' })
    assert.ok(info.visible && info.overflow <= 0)
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  for (const id of ['top', 'side', 'front', 'three', 'focus', 'projection', 'home']) {
    await page.click('#' + id)
    await page.waitForFunction(() => !window.ropeSnapshot().moving)
    if (['top', 'side', 'front', 'three', 'home'].includes(id)) {
      assert.equal(await page.getAttribute('#cameraPanel', 'data-angle'), id)
      assert.equal(
        await page.locator('#' + id).evaluate((b) => getComputedStyle(b).backgroundColor),
        'rgb(85, 228, 201)',
      )
    }
  }
  for (const profile of ['Standard', 'Stiff', 'Flexible']) {
    await page.locator('#profile button').filter({ hasText: profile }).click()
    await waitTicks(48)
    await pause()
    const { r } = await state()
    profiles.push({ profile, ...r.mat })
  }
  assert.equal(new Set(profiles.map((r) => r.EI)).size, 3)
  for (const id of ['hanging', 'loose', 'turns', 'bundle', 'tension', 'relax']) {
    await page.selectOption('#scene', id)
    await waitTicks(id === 'relax' ? 4900 : id === 'tension' ? 3100 : 140)
    const perf = await rate()
    await pause()
    const old = await state()
    console.log(id, perf, old.r.time, old.contact.active.length)
    assert.equal(await page.isChecked('#normals'), false)
    assert.ok(perf.rate > 0 && perf.fps > 0)
    if (id === 'tension') assert.ok(-old.r.force[288] > 1.49 && old.contact.load > 0)
    if (id === 'relax') assert.equal(Math.abs(old.r.force[288]), 0)
    if (id === 'bundle' || id === 'turns' || id === 'tension')
      await page.screenshot({ path: 'dist/' + id + '-03c.png' })
    const p = await page.evaluate(() => window.ropeSnapshot().points.at(-1))
    await page.mouse.move(...p)
    await page.mouse.down()
    await page.waitForFunction(() => !!window.ropeSnapshot().goal, null, { timeout: 2200 })
    const chosen = await state()
    await page.mouse.move(p[0] + 24, p[1] - 27, { steps: 4 })
    await page.mouse.wheel(0, -100)
    await page.waitForFunction(() => +document.querySelector('#gripState').dataset.depth < -0.01)
    const moved = await state()
    assert.notDeepEqual(moved.contact.grip.goal, chosen.contact.grip.goal)
    await page.mouse.up()
    assert.equal((await state()).contact.grip, null)
    if (id === 'tension') {
      await page.click('#unload')
      await page.click('#play')
      await waitTicks(old.r.ticks + 1010)
      await pause()
      assert.equal(Math.abs((await state()).r.force[288]), 0)
    }
    runs.push({
      id,
      ...perf,
      pairs: old.contact.active.length,
      t: old.r.time,
      normal: old.contact.load,
      force: -old.r.force[288],
      u: chosen.contact.grip.u,
    })
  }
  // With zero self friction the tightening run needs real refinements.
  // Export on pause and compare one step across Node and Edge.
  await page.selectOption('#friction', '0,0')
  await page.selectOption('#scene', 'tension')
  await page.waitForSelector('#rejectLog:visible', { timeout: 60000 })
  await pause()
  const downloading = page.waitForEvent('download')
  await page.click('#rejectLog')
  const file = await downloading
  const data = JSON.parse(readFileSync(await file.path(), 'utf8'))
  assert.ok(data.rejections.length > 0 && data.rejections.every((e) => e.reason && e.k > 0 && e.limit > 0))
  const { r, c } = restore(data.state)
  c.advance(r)
  await page.click('#step')
  await waitTicks(r.ticks)
  const next = await state()
  const delta = Math.max(...r.x.map((v, i) => Math.abs(v - next.r.x[i])))
  assert.ok(delta < 1e-9 && next.r.ticks === r.ticks)
  const journal = { events: data.rejections.length, ticks: r.ticks, delta }
  assert.deepEqual(errors, [])
  writeFileSync(
    'results/validation-03c-03e.json',
    JSON.stringify(
      { browser: browser.version(), layout, profiles, runs, journal, errors, status: 'PASS' },
      null,
      2,
    ) + '\n',
  )
} finally {
  await browser.close()
}
