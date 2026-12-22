import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { scenario } from '../dual/plans.mjs'
const file = 'dist/Rope-04B.html'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const results = {
  edge: browser.version(),
  sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  offline: true,
  external: [],
  errors: [],
  runs: [],
}
async function run(width, height) {
  const p = await browser.newPage({ viewport: { width, height }, offline: true })
  const a = { width, height, shots: [], tutorial: [], exports: [], keys: [], checks: [] }
  results.runs.push(a)
  p.setDefaultTimeout(6500)
  p.on('pageerror', (e) => results.errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) results.external.push(r.url())
  })
  p.on('console', (m) => {
    if (m.type() === 'error') results.errors.push(m.text().slice(0, 250))
  })
  const prefix = 'artifacts/04B/' + width + '/'
  mkdirSync(prefix, { recursive: true })
  const get = (f) => p.evaluate(f)
  const state = () => get(() => JSON.parse(window.ropeSnapshot().physics))
  const pose = () => get(() => window.ropeSnapshot().pose)
  const goal = async () => {
    const { contact: c } = await state()
    return [c.grip?.goal, c.right?.goal]
  }
  const ticks = () => get(() => window.ropeTiming().ticks)
  const pt = (i) => p.evaluate((i) => window.ropeSnapshot().points[i], i)
  const wait = (t) => p.waitForTimeout(t)
  const click = (id) => p.click('#' + id)
  const key = (k) => p.keyboard.press(k)
  const until = (cond) => p.waitForFunction(cond)
  const settle = async () => {
    await wait(80)
    await until(() => !window.ropeTiming().moving)
  }
  const stage = async (n) => {
    await p.waitForFunction((x) => window.ropeTiming().stage === x, n)
    a.tutorial.push(n)
  }
  const shot = async (name) => {
    await wait(300)
    const outside = await get(() =>
      Array.from(
        document.querySelectorAll(
          '#titlePage h1,#titlePage button,#hud .surface,#dialog,#hintLine,#depthTag',
        ),
      )
        .filter((e) => e.offsetWidth)
        .filter((e) => {
          const b = e.getBoundingClientRect()
          return (
            b.x < 0 ||
            b.y < 0 ||
            b.right > innerWidth + 0.5 ||
            b.bottom > innerHeight + 0.5 ||
            e.scrollWidth > e.clientWidth + 2
          )
        })
        .map((e) => e.id || e.className || e.tagName),
    )
    assert.deepEqual(outside, [], name + ' overflow ' + outside)
    await p.screenshot({ path: prefix + name + '.png' })
    a.shots.push(name)
    console.log(width, name)
  }
  await p.goto(pathToFileURL(file).href + '?inspect&test')
  await wait(650)
  assert.equal(await p.locator('#titlePage button:disabled').count(), 3)
  await shot('01-menu')
  await click('enter')
  await until(() => window.ropeTiming().ticks > 500)
  assert.ok(!(await p.locator('#scene').isVisible()))
  const init = await state()
  assert.equal(init.r.n, 96)
  assert.ok(!init.contact.grip && !init.contact.right && init.contact.mode === 'dual')
  a.checks.push('straight start without grips, hidden developer mode')
  await stage(1)
  await shot('03-work')
  await click('skip')
  await stage(0)
  await p.mouse.move(width / 2, height * 0.5)
  await p.mouse.wheel(0, 355)
  await settle()
  await shot('02-workshop')
  await key('Home')
  await settle()
  await key('2')
  await settle()
  const center = await pt(48)
  await p.keyboard.down('Alt')
  await p.mouse.click(...center)
  await p.keyboard.up('Alt')
  await settle()
  await p.mouse.move(...(await pt(48)))
  for (let i = 0; i < 3; i++) {
    await p.mouse.wheel(0, -450)
    await settle()
  }
  await p.mouse.move(50, 100)
  await shot('04-braid')
  await click('back')
  const paused = await ticks()
  await wait(220)
  assert.equal(await ticks(), paused)
  await click('continue')
  await wait(270)
  assert.ok((await ticks()) > paused)
  await click('back')
  await click('train')
  await stage(1)
  await settle()
  await key('q')
  const down = async (i) => {
    const [x, y] = await pt(i)
    await p.mouse.move(x, y)
    await p.mouse.down()
    return [x, y]
  }
  const [x, y] = await down(20)
  await stage(2)
  await p.mouse.move(x + 48, y - 70, { steps: 10 })
  await stage(3)
  await p.mouse.up()
  await stage(4)
  await key('e')
  await stage(5)
  const [u, v] = await down(76)
  await stage(6)
  await p.mouse.move(u - 35, v - 94, { steps: 12 })
  await p.keyboard.down('Shift')
  await p.mouse.wheel(0, -100)
  await wait(100)
  await p.keyboard.up('Shift')
  await stage(7)
  a.depth = await p.locator('#depthTag').textContent()
  await shot('05-dual')
  await p.mouse.up()
  const both = await goal()
  assert.ok(both.every(Boolean))
  await key('2')
  await settle()
  await stage(8)
  await shot('06-top')
  await click('skip')
  await key('Tab')
  assert.equal(await get(() => window.ropeTiming().side), 'Left')
  for (const k of ['1', '3', '4', 'f', 'o', 'Home']) {
    await key(k)
    await settle()
    assert.deepEqual(await goal(), both)
    a.keys.push(k)
  }
  await p.mouse.move(width / 2, height / 2)
  await p.mouse.down({ button: 'right' })
  const before = await pose()
  await p.mouse.move(width * 0.61, height * 0.44, { steps: 6 })
  await p.mouse.up({ button: 'right' })
  assert.notDeepEqual((await pose()).dir, before.dir)
  await p.keyboard.down('Space')
  await p.keyboard.down('d')
  await wait(155)
  await p.keyboard.up('d')
  await p.keyboard.up('Space')
  assert.notDeepEqual((await pose()).center, before.center)
  assert.deepEqual(await goal(), both)
  await key('Home')
  await settle()
  await click('freeze')
  const t = await ticks()
  await wait(210)
  assert.equal(await ticks(), t)
  await click('unpause')
  await wait(250)
  assert.ok((await ticks()) > t)
  await click('back')
  await click('continue')
  assert.deepEqual(await goal(), both)
  await click('guide')
  await shot('07-help')
  await key('Escape')
  assert.deepEqual(await goal(), both)
  await key('F8')
  await wait(300)
  assert.equal(await p.inputValue('#scene'), 'dual')
  assert.deepEqual(await goal(), both)
  await click('play')
  await shot('08-developer')
  for (const id of ['recording', 'diagnose', 'rejectLog']) {
    const dl = p.waitForEvent('download')
    await click(id)
    const record = JSON.parse(readFileSync(await (await dl).path()))
    if (id === 'recording') {
      assert.ok(record.events.length > 0 && record.end === (await ticks()))
      const out = await p.evaluate((r) => window.ropeReplay(r), record)
      const physical = (await state()).r
      const diff = Math.max(...out.x.map((x, i) => Math.abs(x - physical.x[i])))
      assert.ok(diff <= 1e-9)
      a.exportDeltaM = diff
    } else {
      assert.ok(Array.isArray(record.rejections) && record.state)
      if (id === 'diagnose') assert.ok(record.worker.acceptedSubsteps > 0 && record.metrics)
    }
    a.exports.push(id)
  }
  await key('F8')
  assert.deepEqual(await goal(), both)
  await click('unpause')
  await key('q')
  await key('r')
  await wait(100)
  assert.deepEqual(await goal(), [undefined, both[1]])
  await p.mouse.click(...(await pt(26)))
  await wait(100)
  assert.ok((await goal()).every(Boolean))
  await key('Escape')
  await wait(100)
  assert.deepEqual(await goal(), [undefined, undefined])
  a.checks.push(
    'pause, resume, menu, continue, Tab, Q/E, RMB, Shift wheel, Space+D, invariant goals, R, regrip, Esc',
  )
  await click('withPost')
  await wait(380)
  assert.equal((await state()).contact.mode, 'bollard')
  await shot('10-post')
  await click('flat')
  await click('restart')
  const plan = scenario(6)
  await p.evaluate(({ commands, end }) => window.ropeQueue(commands, end), plan)
  await p.waitForFunction((t) => window.ropeTiming().ticks === t, plan.end, { timeout: 20000 })
  await key('2')
  await settle()
  const knot = await pt(26)
  await p.keyboard.down('Alt')
  await p.mouse.click(...knot)
  await p.keyboard.up('Alt')
  await settle()
  await p.mouse.move(width / 2, height / 2)
  await p.mouse.wheel(0, 430)
  await settle()
  await p.mouse.move(30, height / 2)
  await shot('11-loop')
  a.loop = await get(() => window.ropeTiming())
  await key('F8')
  await p.selectOption('#scene', 'hands')
  await wait(160)
  assert.equal((await state()).contact.mode, 'hands')
  await key('F8')
  await wait(250)
  assert.equal((await state()).contact.mode, 'dual')
  await click('options')
  await shot('09-settings')
  await p.selectOption('#quality', 'Low')
  await p.selectOption('#shadows', { index: 2 })
  await p.locator('#sensitivity').press('ArrowRight')
  await p.locator('#depth').press('ArrowLeft')
  await p.uncheck('#hints')
  if (await p.locator('#screen').isVisible()) {
    await click('screen')
    await wait(260)
    a.fullscreen = await get(() => !!document.fullscreenElement)
    if (a.fullscreen) {
      await click('screen')
      await until(() => !document.fullscreenElement)
    }
  }
  await click('done')
  await wait(300)
  assert.equal(await get(() => document.querySelector('#view canvas').width), Math.floor(width * 0.72))
  await p.reload()
  await click('prefs')
  const prefs = await get(() =>
    ['quality', 'shadows', 'sensitivity', 'depth', 'hints'].map((k) => {
      const f = document.getElementById(k)
      return k === 'hints' ? f.checked : f.tagName === 'SELECT' ? f.selectedIndex : f.value
    }),
  )
  assert.deepEqual(prefs, [0, 2, '1.1', '0.9', false])
  a.settings = prefs
  await p.selectOption('#quality', 'High')
  await click('done')
  await click('enter')
  await wait(350)
  assert.equal(await get(() => document.querySelector('#view canvas').width), Math.floor(width * 1.18))
  assert.equal((await state()).r.n, 96)
  await p.close()
}
try {
  await run(1366, 768)
  await run(1920, 1080)
  assert.deepEqual([...results.errors, ...results.external], [])
  results.status = 'PASS'
} finally {
  writeFileSync('results/game-04b.json', JSON.stringify(results, null, 2) + '\n')
  await browser.close()
}
