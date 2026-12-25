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
page.setDefaultTimeout(30000)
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
async function drive(plan) {
  let i = 0
  const m = page.mouse
  for (const [time, h, ...a] of plan) {
    if (h === 'X') await key('Escape')
    else if (h !== '-') {
      await key(h === 'L' ? 'q' : 'e')
      const s = await read()
      if (!a.length) await key('r')
      if (a.length === 1) await m.click(...s.points[a[0]])
      if (a.length === 3) {
        const [x, y, z] = s[h].goal.map((v) => 1000 * v),
          k = s.rect.height / s.pose.span / 1000
        await m.move(675, 370)
        await m.down()
        if (Math.abs(a[1] - y) > 1) {
          await m.wheel(0, (y - a[1]) * 2.5)
          await page.waitForTimeout(80)
        }
        await m.move(675 + (a[0] - x) * k, 370 + (a[2] - z) * k, { steps: 4 })
        await m.up()
      }
    }
    await wait(Math.max(320, time))
    if (i === 1 && run.id !== 'solo') {
      const m = page.mouse
      await m.move(510, 390)
      await m.down({ button: 'right' })
      await m.move(550, 431, { steps: 5 })
      await m.up({ button: 'right' })
      run.orbit = (await read()).pose
      await top()
    }
    const state = await stats()
    const event = { i, step: state.step, msg: state.tip, action: state.history.at(-1) }
    run.events.push(event)
    console.log(i++, state.step, state.tip)
    if ([3, 8, 9, 13, 14].includes(i)) await shot(run.id + '-' + i)
    const s = await read(),
      g = s[h]
    console.log(s.tick, h, g?.u?.toFixed(2), g ? mm(g.goal).join('/') : '-', diagram(s.x).seq.join(','))
  }
}

try {
  results.edge = browser.version()
  await page.goto(pathToFileURL(file).href + '?inspect')
  const click = (id) => page.click('#' + id)
  await click('train')
  await shot('book')
  for (const [id, plan] of Object.entries({ K01, K02 })) {
    run = { id, events: [] }
    results.runs.push(run)
    if (id === 'K02') {
      await click('back')
      await click('train')
    }
    await click(id)
    await wait(400)
    await shot(id + '-start')
    await drive(plan)
    await wait(1280)
    run.final = await stats()
    run.audio = await page.evaluate(() => {
      const { loaded, peak, enabled, counts, shots, dropped, error } = window.ropeAudio()
      return { loaded, peak, enabled, counts, shots, dropped, error }
    })
    console.log(id, run.final.complete, run.final.step, run.final.verdict)
    await shot(id + '-finish')
    writeFileSync(
      'results/04D/mouse-' + id + '.json',
      JSON.stringify(await page.evaluate(() => window.ropeLog())),
    )
  }
  await page.reload()
  await click('train')
  await shot('progress')
  results.ranks = await page.locator('.cards b').allTextContents()
  await click('challenge')
  await click('K01')
  await wait(470)
  run = { id: 'solo', events: [] }
  results.runs.push(run)
  await drive(K01)
  await wait(1120)
  run.final = await stats()
  await shot('solo-finish')
  writeFileSync('results/04D/mouse-solo.json', JSON.stringify(await page.evaluate(() => window.ropeLog())))
  console.log('solo', run.final.complete, run.final.rank)
  if (results.errors.length || results.requests.length || results.runs.some((a) => !a.final.complete))
    process.exitCode = 1
} catch (e) {
  process.exitCode = 1
  results.errors.push(e.message)
  console.log(e.message)
  await shot('error')
} finally {
  writeFileSync('results/04D/browser.json', JSON.stringify(results, null, 2))
  await browser.close()
}
