import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(String(err)))
  await page.goto(pathToFileURL('dist/Rope-Lab-03E.html').href + '?legacy&inspect')
  const read = () => page.evaluate(() => JSON.parse(window.ropeSnapshot().physics))
  const pause = async () => {
    if ((await page.innerText('#status')) === 'Расчёт') await page.click('#play')
  }
  const edit = async (id, value) => {
    await page.fill('#' + id, value)
    await page.press('#' + id, 'Tab')
  }
  const check = async () => {
    const { contact: c } = await read()
    assert.deepEqual(
      [c.staticMu, c.kineticMu, c.support.staticMu, c.support.kineticMu],
      [0.65, 0.5, 0.24, 0.2],
    )
  }
  await page.waitForFunction(() => +document.querySelector('#time').dataset.ticks > 100)
  await pause()
  const initial = await read()
  assert.equal(initial.contact.support.count, 97)
  await page.screenshot({ path: 'dist/stand-03b.png' })
  await page.selectOption('#friction', '.65,.5')
  await edit('surfaceS', '.24')
  await edit('surfaceK', '.2')
  await check()
  assert.equal((await read()).r.ticks, initial.r.ticks)
  await page.click('#reset')
  await check()
  await page.uncheck('#floorOn')
  await page.waitForFunction(() => +document.querySelector('#time').dataset.ticks > 340)
  await pause()
  const free = await read()
  assert.ok(free.r.x[1] < -0.1 && free.r.v[1] < -1 && free.contact.support.count === 0)
  assert.ok(Object.values(free.r.w).every((x) => x > 0))
  await page.selectOption('#scene', 'table')
  await check()
  assert.ok(await page.isHidden('#floorLabel'))
  assert.equal(await page.isDisabled('#surfaceK'), false)
  await page.selectOption('#scene', 'hands')
  await check()
  assert.equal(await page.isChecked('#floorOn'), false)
  await page.check('#floorOn')
  await page.waitForFunction(() => +document.querySelector('#time').dataset.ticks > 120)
  await pause()
  const ground = await read()
  assert.ok(ground.contact.support.load > 0.9 && ground.r.x[1] >= 0.00599)
  await edit('ropeK', '.8')
  assert.equal((await read()).contact.staticMu, 0.8)
  await page.selectOption('#scene', 'floor')
  await page.uncheck('#floorOn')
  await page.selectOption('#speed', '1')
  await page.waitForFunction(() => +document.querySelector('#time').dataset.ticks > 510)
  await pause()
  const trial = await read()
  assert.ok(trial.r.x[1] < 0 && !trial.contact.count)
  assert.deepEqual(errors, [])
  const result = {
    version: browser.version(),
    freeY: free.r.x[1],
    groundY: ground.r.x[1],
    load: ground.contact.support.load,
    trialY: trial.r.x[1],
    errors,
    pass: true,
  }
  console.log(result)
  writeFileSync('results/validation-03b-03e.json', JSON.stringify(result, null, 2) + '\n')
} finally {
  await browser.close()
}
