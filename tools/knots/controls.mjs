import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { diagram, mm } from './stand.mjs'
import { K01, K02 } from './plans.mjs'
import { mkdirSync, copyFileSync, readFileSync, mkdtempSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const dir = 'artifacts/04D/'
mkdirSync(dir, { recursive: true })
const file = join(mkdtempSync(join(tmpdir(), 'RopeD-')), 'Rope-04D.html')
copyFileSync('dist/Rope-04D.html', file)
const results = {
  sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  errors: [],
  requests: [],
  runs: [],
}
let run
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, offline: true })
page.setDefaultTimeout(24000)
page.on('pageerror', (e) => results.errors.push(e.message))
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) results.requests.push(r.url())
})
const shot = async (name) => {
  await page.screenshot({ path: dir + name + '.jpg', quality: 87 })
}
const stats = () => page.evaluate(() => window.ropeTiming().mission)
const key = (k) => page.keyboard.press(k)
const read = () =>
  page.evaluate(() => {
    const s = window.ropeSnapshot(),
      { r, contact: c } = JSON.parse(s.physics)
    return { ...s, physics: null, x: Object.values(r.x), L: c.grip, R: c.right, tick: r.ticks }
  })
const wait = async (t) => {
  const tick = await page.evaluate(() => window.ropeTiming().ticks)
  await page.waitForFunction((t) => window.ropeTiming().ticks >= t, t + tick)
}
async function top() {
  await key('2')
  await page.waitForTimeout(600)
  if ((await read()).pose.lens !== 'OrthographicCamera') {
    await key('o')
    await page.waitForTimeout(600)
  }
  console.log((await read()).pose)
}

import assert from 'node:assert/strict'
const click = (id) => page.click('#' + id)
const timer = () => page.evaluate(() => window.ropeTiming())
const audio = () => page.evaluate(() => window.ropeAudio())
const bytes = async () =>
  createHash('sha256')
    .update(new Uint8Array(await page.evaluate(() => window.ropeBytes())))
    .digest('hex')
const record = (name, value) => {
  console.log(name, JSON.stringify(value).slice(0, 130))
  results[name] = value
}
try {
  await page.goto(pathToFileURL(file).href + '?inspect&test')
  await click('train')
  await click('K01')
  await wait(540)
  const m = page.mouse
  const pick = async (i) => {
    await m.click(...(await read()).points[i])
    await wait(355)
  }
  await pick(96)
  record('errorCue', (await stats()).tip)
  await shot('mistake')
  await click('undo')
  await wait(240)
  await pick(15)
  await key('e')
  await pick(96)
  record('initial', await stats())
  await click('fullDemo')
  const a = await bytes(),
    at = await timer()
  await page.waitForTimeout(1300)
  await click('slow')
  await click('togglePlay')
  await shot('ghost')
  await click('loopPlay')
  await page.waitForTimeout(550)
  const b = await bytes(),
    bt = await timer()
  record('ghost', {
    a,
    b,
    ticks: [at.ticks, bt.ticks],
    step: [at.mission.step, bt.mission.step],
    complete: bt.mission.complete,
  })
  assert.equal(a, b)
  assert.equal(at.ticks, bt.ticks)
  assert.equal(at.mission.step, bt.mission.step)
  await click('endPlay')
  await click('watch')
  await page.waitForTimeout(500)
  await click('endPlay')
  await click('sample')
  await page.waitForTimeout(500)
  await click('endPlay')
  await wait(300)
  const rest = await read()
  await m.move(680, 365)
  await m.down()
  await m.wheel(0, -245)
  await page.waitForTimeout(120)
  await m.up()
  await wait(750)
  await click('prior')
  await wait(230)
  const restored = await read()
  const previousSound = await audio()
  await click('undo')
  await wait(330)
  const current = await read(),
    sound = await audio()
  record('checkpoint', {
    step: (await stats()).step,
    before: [rest.L?.u, rest.R?.u],
    after: [current.L?.u, current.R?.u],
    goals: [current.L?.goal, current.R?.goal],
    side: (await timer()).side,
    shots: [previousSound.shots, sound.shots],
    pose: current.pose,
    rank: (await stats()).rank,
    ticks: [rest.tick, restored.tick, current.tick],
  })
  assert.equal(current.L?.u, rest.L?.u)
  assert.equal(current.R?.u, rest.R?.u)
  assert.deepEqual(current.R?.goal, rest.R?.goal)
  await click('levels')
  await click('help0')
  await shot('unassisted')
  record('off', await stats())
  await key('F8')
  await page.waitForTimeout(640)
  record('debug', await page.textContent('#audioDebug'))
  await shot('debug')
  await key('F8')
  await click('free')
  await wait(500)
  record('free', await timer())
  await click('withPost')
  await wait(470)
  await shot('free')
  await click('flat')
  await wait(300)
  await click('back')
  await click('knots')
  await click('K02')
  const mem = []
  for (let i = 0; i < 14; i++) {
    await click('restart')
    await wait(230)
    const t = await timer()
    mem.push([
      i,
      t.mission.rank,
      t.mission.step,
      t.mission.checkpoints,
      await page.evaluate(() => performance.memory?.usedJSHeapSize),
    ])
  }
  record('restarts', mem)
  record('audio', {
    enabled: sound.enabled,
    state: sound.state,
    loaded: sound.loaded,
    error: sound.error,
    peak: sound.peak,
    counts: sound.counts,
  })
  await click('back')
  await click('tasks')
  await click('K01')
  record('practice', await stats())
  if (results.errors.length || results.requests.length) throw Error('Offline or JS failure')
} catch (e) {
  results.errors.push(e.message)
  console.log(e.message)
  await shot('controls-error')
  process.exitCode = 1
} finally {
  writeFileSync('results/04D/controls.json', JSON.stringify(results, null, 2))
  await browser.close()
}
