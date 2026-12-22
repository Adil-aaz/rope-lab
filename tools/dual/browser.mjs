import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { scenario, compile, dual } from './plans.mjs'
import { replay } from '../../src/physics/session.ts'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const viewport = { width: 1366, height: 768 }
const page = await browser.newPage({ viewport, offline: true })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
const report = { edge: browser.version(), viewport, errors }
const time = () => page.evaluate(() => window.ropeTiming())
const snap = () => page.evaluate(() => window.ropeSnapshot())
const state = async () => JSON.parse((await snap()).physics)
const wait = () => page.waitForFunction(() => !window.ropeTiming().moving)
const key = (code) => page.keyboard.press(code)
const drag = async (i, x, y) => {
  const p = (await snap()).points[i]
  await page.mouse.move(...p)
  await page.mouse.down()
  await page.mouse.move(p[0] + x, p[1] + y, { steps: 5 })
  return [p[0] + x, p[1] + y]
}
const download = async (id) => {
  const event = page.waitForEvent('download')
  await page.click('#' + id)
  return JSON.parse(readFileSync(await (await event).path()))
}
const save = (id, q) => writeFileSync('results/' + id + '-03e.json', JSON.stringify(q, null, 2) + '\n')
const compare = async (log) => {
  const { r } = replay(log),
    s = (await state()).r
  assert.equal(log.end, s.ticks)
  for (const key of ['x', 'v'])
    assert.ok(
      r[key].every((v, i) => s[key][i] === v),
      key + ' mismatch at ' + log.end,
    )
}
async function run(id, plan, camera = false) {
  await page.evaluate(({ commands, end }) => window.ropeQueue(commands, end), plan)
  if (camera) {
    await page.waitForFunction(() => window.ropeTiming().ticks > 180)
    await key('2')
    await page.waitForTimeout(420)
    await key('3')
  }
  await page.waitForFunction((t) => window.ropeTiming().ticks === t, plan.end)
  const log = await page.evaluate(() => window.ropeLog())
  await compare(log)
  if (id) save('replay-' + id, log)
  return log
}
try {
  await page.goto(pathToFileURL('dist/Rope-Lab-03E.html').href + '?inspect&test')
  await page.waitForFunction(() => window.ropeTiming().ticks > 420)
  await page.click('#play')
  const start = await state()
  assert.ok(start.r.n === 96 && Object.values(start.r.w).every((w) => w > 0))
  await drag(18, 12, -47)
  await page.mouse.wheel(0, -100)
  await page.waitForTimeout(80)
  const regular = (await snap()).goal
  await page.keyboard.down('Shift')
  await page.mouse.wheel(0, -100)
  await page.keyboard.up('Shift')
  await page.waitForTimeout(80)
  const fine = (await snap()).goal
  report.fineDelta = Math.hypot(...fine.map((v, i) => v - regular[i]))
  assert.ok(report.fineDelta > 0.005 && report.fineDelta < 0.02)
  await page.mouse.up()
  await key('e')
  assert.equal((await time()).side, 'Right')
  await drag(18, 0, 0)
  await page.mouse.up()
  assert.equal((await state()).contact.right, null)
  const [x, y] = await drag(76, -18, -40)
  await page.mouse.up()
  const before = await state()
  assert.ok(before.contact.right && before.contact.grip)
  await key('Tab')
  assert.equal((await time()).side, 'Left')
  await key('e')
  await page.mouse.move(x - 100, y - 60)
  await page.mouse.down()
  assert.deepEqual((await state()).contact, before.contact)
  for (const [k, angle] of [
    ['1', 'three'],
    ['2', 'top'],
    ['3', 'front'],
    ['4', 'side'],
    ['f', 'side'],
    ['o', 'side'],
    ['Home', 'home'],
  ]) {
    await key(k)
    await wait()
    assert.equal(await page.getAttribute('#cameraPanel', 'data-angle'), angle)
    if (k === 'o') assert.equal((await snap()).pose.lens, 'OrthographicCamera')
    assert.deepEqual((await state()).contact, before.contact)
  }
  await page.mouse.move(x - 100, y - 60)
  const after = await state()
  const jump = Math.hypot(...before.contact.right.goal.map((v, i) => v - after.contact.right.goal[i]))
  assert.ok(jump < 1e-10)
  report.jump = jump
  await page.keyboard.down('Space')
  await page.keyboard.down('d')
  await page.waitForTimeout(200)
  const pose = await page.evaluate(() => {
    // Sample at the blur boundary. Separate Playwright calls can span a pan frame.
    const pose = window.ropeSnapshot().pose
    window.dispatchEvent(new Event('blur'))
    return pose
  })
  await page.keyboard.up('d')
  await page.keyboard.up('Space')
  assert.ok(!(await time()).dragging)
  await page.mouse.move(x, y)
  await page.mouse.up()
  assert.deepEqual((await snap()).pose.center, pose.center)
  assert.ok(Math.abs(pose.center[0]) > 0)
  assert.deepEqual((await state()).contact, after.contact)
  const old = (await snap()).pose.dir
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(x + 80, y + 60, { steps: 6 })
  await page.mouse.up({ button: 'right' })
  assert.notDeepEqual((await snap()).pose.dir, old)
  assert.deepEqual((await state()).contact, after.contact)
  await page.click('#play')
  await page.waitForFunction(() => window.ropeTiming().events > 1)
  await page.waitForTimeout(350)
  await page.click('#play')
  const one = (await state()).contact.grip
  await key('r')
  assert.equal((await state()).contact.right, null)
  assert.deepEqual((await state()).contact.grip, one)
  await drag(96, 12, -20)
  await page.mouse.up()
  assert.ok((await state()).contact.right)
  await page.click('#step')
  await page.waitForFunction(() => !window.ropeTiming().pending)
  await key('Escape')
  await page.click('#step')
  await page.waitForFunction(() => !window.ropeTiming().pending)
  const released = await state()
  assert.equal(released.contact.grip, null)
  assert.equal(released.contact.right, null)
  const real = await download('recording')
  await compare(real)
  save('replay-pointer', real)
  const diagnostic = await download('diagnose')
  assert.equal(diagnostic.state.ticks, real.end)
  await page.click('#reset')
  const restart = await page.evaluate(() => window.ropeLog().initial)
  assert.deepEqual(restart, real.initial)
  report.pointer = { ticks: real.end, events: real.events.length }
  console.log('pointer', report.pointer)
  const d = await run('dual-grip', compile(dual))
  const cam = await run('camera-grips', compile(dual), true)
  assert.deepEqual(cam, d)
  report.cameraEqual = true
  const loop = await run('free-loop', scenario(5))
  const threaded = await run('threading', scenario(6))
  assert.deepEqual(
    loop.events,
    threaded.events.filter((e) => e.tick < loop.end),
  )
  assert.deepEqual(await download('recording'), threaded)
  report.ticks = [d.end, loop.end, threaded.end]
  await page.click('#play')
  await key('f')
  await wait()
  await page.screenshot({ path: 'artifacts/03E-grips.png' })
  mkdirSync('artifacts/03E', { recursive: true })
  for (const [i, tick] of [10, 1595, 3175, 4493, 5003, 5423].entries()) {
    const plan = scenario(6)
    await run(null, { commands: plan.commands.filter((q) => q.tick < tick), end: tick })
    await page.click('#play')
    if (i > 0) {
      await key(i < 3 ? '2' : '1')
      await wait()
      if (i >= 2) {
        const pts = (await snap()).points
        const x = pts[31][0],
          y = pts[31][1]
        await page.mouse.move(x, y)
        await page.mouse.wheel(0, i === 2 ? -260 : -405)
        await wait()
      }
    }
    await page.waitForTimeout(80)
    await page.locator('.viewport').screenshot({ path: 'artifacts/03E/' + (i + 1) + '.png' })
  }
  assert.deepEqual(errors, [])
  report.status = 'PASS'
} finally {
  save('browser', report)
  await browser.close()
}
