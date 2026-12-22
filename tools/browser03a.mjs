import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
const viewport = { width: 1366, height: 768 }
const page = await browser.newPage({ viewport }),
  mouse = page.mouse
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text())
})
const snapshot = () => page.evaluate(() => window.ropeSnapshot())
const pose = async () => (await snapshot()).pose
const difference = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))
const settle = () => page.waitForFunction(() => !window.ropeSnapshot().moving, null, { timeout: 3000 })
const choose = async (id) => {
  await page.click('#' + id)
  await settle()
  return pose()
}
const drag = async (x, y, dx, dy, button = 'left') => {
  await mouse.move(x, y)
  await mouse.down({ button })
  await mouse.move(x + dx, y + dy, { steps: 12 })
  await mouse.up({ button })
}
const bounded = async () => {
  const { points, rect } = await snapshot()
  const peak = Math.max(
    ...points.map(([x, y]) =>
      Math.max(
        Math.abs(((x - rect.left) / rect.width) * 2 - 1),
        Math.abs(((y - rect.top) / rect.height) * 2 - 1),
      ),
    ),
  )
  assert.ok(peak < 0.9, 'Clipped rope ' + peak)
  return peak
}
try {
  await page.goto(pathToFileURL('dist/Rope-Lab-03E.html').href + '?legacy&inspect')
  await page.selectOption('#scene', 'thread')
  await page.waitForFunction(() => +document.querySelector('#time').dataset.ticks > 320)
  await page.click('#play')
  const before = await snapshot(),
    home = before.pose
  assert.equal(home.lens, 'PerspectiveCamera')
  assert.equal(await page.locator('#status').innerText(), 'Пауза')
  const compass = async () => page.locator('#compass').evaluate((e) => e.toDataURL())
  const original = await compass()
  await drag(650, 284, 88, 92)
  const orbit = await pose()
  assert.ok(difference(orbit.dir, home.dir) > 0.1 && difference(orbit.center, home.center) < 1e-9)
  assert.ok((await compass()) !== original)
  await drag(650, 284, 33, 40, 'right')
  const pan = await pose()
  assert.ok(difference(pan.center, orbit.center) > 0.01 && difference(pan.dir, orbit.dir) < 1e-8)
  await page.keyboard.down('Shift')
  await drag(650, 284, -50, 18)
  await page.keyboard.up('Shift')
  const shifted = await pose()
  assert.ok(difference(pan.center, shifted.center) > 0.01 && difference(pan.dir, shifted.dir) < 1e-8)
  await mouse.wheel(0, -220)
  await settle()
  const zoom = await pose()
  assert.ok(zoom.span < shifted.span)
  const focused = await choose('focus')
  assert.ok(difference(zoom.dir, focused.dir) < 1e-8)
  const views = {},
    coverage = [await bounded()]
  for (const a of ['top', 'front', 'side', 'three', 'top', 'front', 'side', 'three']) {
    const v = await choose(a)
    if (views[a]) assert.ok(difference(views[a].dir, v.dir) < 1e-8)
    views[a] = v
    coverage.push(await bounded())
  }
  assert.ok(views.top.dir[1] > 0.9999 && views.front.dir[2] > 0.9999 && views.side.dir[0] > 0.9999)
  const ortho = await choose('projection')
  assert.equal(ortho.lens, 'OrthographicCamera')
  assert.ok(Math.abs(ortho.span - views.three.span) < 1e-9)
  await choose('focus')
  coverage.push(await bounded())
  const homeAgain = await choose('home')
  assert.ok(difference(homeAgain.center, home.center) < 1e-8 && difference(homeAgain.dir, home.dir) < 1e-8)
  await page.keyboard.down('Alt')
  const local = (await snapshot()).points[78]
  await mouse.click(...local)
  await page.keyboard.up('Alt')
  await settle()
  assert.ok((await pose()).span < home.span * 0.6)
  await choose('home')
  for (const width of [393, 936, 1600, 1366]) {
    await page.setViewportSize({ width, height: 768 })
    await page.waitForTimeout(100)
    await choose('focus')
    coverage.push(await bounded())
  }
  await choose('home')
  const after = await snapshot()
  assert.ok(after.physics === before.physics, 'Physics state changed on camera input')
  const state = JSON.parse(before.physics)
  const grabs = []
  for (const id of ['home', 'top', 'front', 'three', 'projection']) {
    await choose(id)
    const s = await snapshot(),
      index = id === 'home' ? 96 : 76
    const [x, y] = s.points[index]
    await mouse.move(x + 2, y - 2)
    await mouse.down()
    await page.waitForFunction(() => !!window.ropeSnapshot().goal, null, { timeout: 1500 })
    const picked = await snapshot()
    const { r, contact } = JSON.parse(picked.physics),
      g = contact.grip
    const i = Math.min(r.n - 1, Math.floor(g.u)),
      t = g.u - i
    const p = [0, 1, 2].map((k) => (1 - t) * r.x[3 * i + k] + t * r.x[3 * i + 3 + k])
    assert.ok(Math.abs(g.u - index) < 2)
    const initial = difference(p, picked.goal)
    assert.ok(initial < 1e-10)
    await mouse.move(x + 37, y - 38, { steps: 4 })
    const moved = await snapshot()
    assert.ok(difference(moved.goal, p) > 0.01)
    await mouse.wheel(0, -100)
    await page.waitForFunction(() => +document.querySelector('#gripState').dataset.depth < -0.01)
    const depth = await snapshot()
    assert.ok(difference(depth.goal, moved.goal) > 0.01)
    assert.ok(
      difference(picked.pose.dir, depth.pose.dir) < 1e-8 &&
        Math.abs(picked.pose.span - depth.pose.span) < 1e-9,
    )
    assert.ok(difference(picked.pose.center, depth.pose.center) < 1e-8)
    if (id === 'top') await page.keyboard.press('Escape')
    await mouse.up()
    assert.ok(!(await snapshot()).goal)
    grabs.push({
      id,
      u: g.u,
      initial,
      move: difference(moved.goal, p),
      depth: difference(depth.goal, moved.goal),
    })
  }
  await choose('home')
  await page.mouse.move(790, 285)
  await page.screenshot({ path: 'dist/stand-03a.png' })
  assert.deepEqual(errors, [])
  const result = {
    version: browser.version(),
    viewport,
    home,
    orbit,
    pan,
    shifted,
    zoom,
    views,
    coverage,
    grabs,
    unchanged: before.physics === after.physics,
    ticks: state.r.ticks,
    particles: state.r.n + 1,
    errors,
    pass: true,
  }
  writeFileSync('results/camera-03e.json', JSON.stringify(result, null, 2) + '\n')
  console.log(result.grabs, result.unchanged)
} finally {
  await browser.close()
}
