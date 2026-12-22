// Check diagnostics under actual retries, without injecting particle states.
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { replay } from '../../src/physics/session.ts'
const samples = JSON.parse(readFileSync('results/free-04a.json'))
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const result = { edge: browser.version(), rows: [], errors: [] }
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, offline: true })
  page.on('pageerror', (e) => result.errors.push(e.message))
  await page.goto(pathToFileURL('dist/Rope-04A.html').href + '?inspect&test')
  await page.click('#enter')
  await page.click('#skip')
  const download = async (id) => {
    const dl = page.waitForEvent('download')
    await page.click('#' + id)
    return JSON.parse(readFileSync(await (await dl).path()))
  }
  for (const q of samples.slice(1)) {
    if (q.scene === 'bollard') await page.click('#withPost')
    const commands = q.recording.events.map(({ tick, actions }) => {
      const a = actions.find((a) => a.type !== 'Reset')
      assert.ok(a)
      return {
        tick,
        hand: a.hand,
        ...(a.type === 'Grab' ? { u: a.u } : a.type === 'Release' ? { release: true } : { goal: a.goal }),
      }
    })
    await page.evaluate(({ commands, end }) => window.ropeQueue(commands, end), { commands, end: q.ticks })
    await page.waitForFunction((t) => window.ropeTiming().ticks === t, q.ticks, { timeout: 45000 })
    await page.click('#freeze')
    await page.keyboard.press('F8')
    const log = await download('recording')
    const diag = await download('diagnose')
    const journal = await download('rejectLog')
    assert.deepEqual(diag.recording, log)
    assert.deepEqual(diag.rejections, journal.rejections)
    assert.equal(log.end, q.ticks)
    assert.equal(journal.rejections.length, q.rejections)
    assert.equal(diag.worker.rejectedAttempts, q.rejections)
    assert.equal(diag.worker.acceptedSubsteps, q.accepted)
    const node = replay(q.recording)
    const worker = await page.evaluate((log) => window.ropeReplay(log), log)
    const delta = (key) =>
      Math.max(
        ...worker[key].map((x, i) =>
          Math.max(Math.abs(x - node.r[key][i]), Math.abs(x - diag.state[key][i])),
        ),
      )
    const x = delta('x'),
      v = delta('v')
    assert.ok(x <= 1e-9 && v <= 1e-8)
    result.rows.push({
      id: q.id,
      scene: q.scene,
      ticks: log.end,
      acceptedSubsteps: q.accepted,
      rejections: journal.rejections.length,
      exportedReasons: [...new Set(journal.rejections.map((q) => q.reason))],
      x,
      v,
    })
    console.log(result.rows.at(-1))
    await page.keyboard.press('F8')
  }
  assert.deepEqual(result.errors, [])
  result.status = 'PASS'
} finally {
  await browser.close()
  writeFileSync('results/exports-04a.json', JSON.stringify(result, null, 2) + '\n')
}
