// Read the stereo game bus. There is no microphone, system capture or speaker loopback.
import { chromium } from 'playwright-core'
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { trial, tasks, compile } from './plans.mjs'
const path = 'artifacts/Rope-04B.html'
const hash = (b) => createHash('sha256').update(b).digest('hex')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const p = await browser.newPage({ viewport: { width: 1366, height: 768 }, offline: true })
p.setDefaultTimeout(12000)
const result = {
  edge: browser.version(),
  hash: hash(readFileSync(path)),
  errors: [],
  external: [],
  checks: [],
}
p.on('pageerror', (e) => result.errors.push(e.message))
p.on('request', (r) => {
  if (/^https?:/.test(r.url())) result.external.push(r.url())
})
const out = 'results/audio-04b.json'
const save = () => writeFileSync(out, JSON.stringify(result, null, 2) + '\n')
const get = () => p.evaluate(() => window.ropeAudio())
const wait = (ms) => p.waitForTimeout(ms),
  click = (id) => p.click('#' + id)
const check = (name, ok) => {
  console.log(name, !!ok)
  result.checks.push({ name, ok: !!ok })
  save()
  assert.ok(ok, name)
}
const queue = async (data, turn = false) => {
  await p.evaluate(({ commands, end }) => window.ropeQueue(commands, end), data)
  if (turn) {
    await p.mouse.move(250, 360)
    await p.mouse.down({ button: 'right' })
    await p.mouse.move(936, 360, { steps: 10 })
    await p.mouse.up({ button: 'right' })
  }
  await p.waitForFunction((end) => window.ropeTiming().ticks === end, data.end)
  await wait(100)
  return get()
}
async function start() {
  await p.evaluate(() => {
    const tap = window.ropeAudioTap(),
      ctx = tap.context,
      proc = ctx.createScriptProcessor(1024, 2, 2)
    const blocks = []
    proc.onaudioprocess = (e) => {
      const x = e.inputBuffer
      blocks.push([x.getChannelData(0).slice(), x.getChannelData(1).slice()])
    }
    tap.connect(proc)
    proc.connect(ctx.destination) // zero-filled output
    window.finishTap = () => {
      tap.disconnect(proc)
      proc.disconnect()
      proc.onaudioprocess = null
      let peak = 0,
        total = [0, 0],
        first = null
      let bytes = ''
      for (const block of blocks) {
        const z = new Int16Array(2048)
        for (let i = 0; i < 1024; i++)
          for (let j = 0; j < 2; j++) {
            const x = block[j][i]
            peak = Math.max(peak, Math.abs(x))
            total[j] += x * x
            if (first === null && Math.abs(x) > 0.002) first = (bytes.length / 4 + i) / ctx.sampleRate
            z[2 * i + j] = Math.round(x * 32767)
          }
        bytes += String.fromCharCode(...new Uint8Array(z.buffer))
      }
      return {
        raw: btoa(bytes),
        peak,
        rate: ctx.sampleRate,
        rms: total.map((n) => Math.sqrt(n / (bytes.length / 4))),
        first,
      }
    }
  })
}
async function end(file) {
  const { raw, ...meta } = await p.evaluate(() => window.finishTap())
  const pcm = Buffer.from(raw, 'base64'),
    buf = Buffer.alloc(44 + pcm.length)
  buf.write('RIFF')
  buf.writeUInt32LE(36 + pcm.length, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(2, 22)
  buf.writeUInt32LE(meta.rate, 24)
  buf.writeUInt32LE(4 * meta.rate, 28)
  buf.writeUInt16LE(4, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(pcm.length, 40)
  pcm.copy(buf, 44)
  if (file) writeFileSync(file, buf)
  return { ...meta, duration: pcm.length / (4 * meta.rate), hash: hash(buf) }
}
try {
  mkdirSync('artifacts/04B', { recursive: true })
  await p.goto(pathToFileURL(path).href + '?inspect&test')
  check('autoplay', (await get()).state === 'idle')
  await click('enter')
  await p.waitForFunction(() => window.ropeAudio().loaded && window.ropeAudio().enabled)
  if (await p.isVisible('#skip')) await click('skip')
  await wait(1200)
  result.idle = await get()
  check('idle', result.idle.nowPeak < 1e-5 && result.idle.active === 0)
  await start()
  result.lift = await queue(compile(tasks.lift))
  await wait(350)
  result.tie = await queue(trial('loosen'))
  await wait(450)
  result.demo = await end('artifacts/Rope-04B-demo.wav')
  check(
    'all processes',
    result.tie.counts.every((x) => x > 0) &&
      result.tie.counts[0] === 7 &&
      result.tie.shots &&
      result.lift.counts[6],
  )
  check(
    'stereo PCM',
    result.demo.rms.every((x) => x > 0.001) && result.demo.peak < 1 && result.demo.duration > 5,
  )
  const pan = { commands: [{ tick: 2700, hand: 'Left', u: 0 }], end: 3300 }
  for (const id of ['front', 'rear']) {
    await start()
    const s = await queue(pan, id === 'rear')
    result[id] = {
      pan: s.pan[0],
      pose: await p.evaluate(() => window.ropeSnapshot().pose),
      pcm: await end(),
    }
    await wait(250)
  }
  const { front: f, rear: r } = result
  check('camera pan', f.pan < 0 && r.pan > 0 && f.pcm.rms[0] > f.pcm.rms[1] && r.pcm.rms[0] < r.pcm.rms[1])
  await queue({ ...compile(tasks.spread), end: 4700 })
  result.static = await get()
  check('steady load', result.static.tension > 0.1 && result.static.nowPeak < 1e-5)
  await p.evaluate((d) => window.ropeQueue(d.commands, d.end), trial('loosen'))
  await wait(970)
  await click('freeze')
  await wait(340)
  result.paused = await get()
  check('pause', result.paused.active === 0 && !result.paused.enabled && result.paused.nowPeak < 1e-5)
  await click('unpause')
  await wait(420)
  check('resume', (await get()).nowPeak > 0.0001)
  await p.evaluate(() => window.dispatchEvent(new Event('blur')))
  await wait(360)
  result.blurred = await get()
  check('blur', !result.blurred.enabled && result.blurred.nowPeak < 1e-5)
  await p.evaluate(() => window.dispatchEvent(new Event('focus')))
  await wait(200)
  check('focus', (await get()).enabled)
  result.reset = []
  for (let i = 0; i < 12; i++) {
    await click(i === 4 ? 'withPost' : i === 5 ? 'flat' : 'restart')
    await wait(120)
    result.reset.push((await get()).sources)
  }
  check(
    'reuse',
    result.reset.every((x) => x === 8),
  )
  const init = () =>
    p.evaluate(() => {
      const s = window.ropeLog().initial
      return { x: s.x, lens: window.ropeSnapshot().pose, mat: s.material }
    })
  const d = await init()
  await click('options')
  await p.screenshot({ path: 'artifacts/04B/settings.png' })
  await click('switchMaterial')
  const a = await init()
  result.materials = [d.mat, a.mat]
  check(
    'A/D reset',
    a.mat.EA === 150 &&
      d.mat.revision === 401 &&
      JSON.stringify(a.x) === JSON.stringify(d.x) &&
      JSON.stringify(a.lens) === JSON.stringify(d.lens) &&
      (await p.evaluate(() => window.ropeTiming().ticks === 0)),
  )
  await click('switchMaterial')
  await p.evaluate(() => {
    for (const [id, v] of [
      ['master', 0.35],
      ['rope', 0.47],
    ]) {
      const f = document.getElementById(id)
      f.value = v
      f.dispatchEvent(new Event('input'))
    }
  })
  await click('enabled')
  await click('done')
  await wait(310)
  check('mute', !(await get()).enabled)
  await click('back')
  await wait(250)
  result.menu = await get()
  check('menu', !result.menu.enabled && !result.menu.active)
  await p.reload()
  result.saved = await get()
  check(
    'saved levels',
    !result.saved.settings.enabled &&
      result.saved.settings.master === 0.35 &&
      result.saved.settings.rope === 0.47,
  )
  await click('prefs')
  await click('enabled')
  await click('done')
  await click('enter')
  await p.waitForFunction(() => window.ropeAudio().loaded && window.ropeAudio().enabled)
  await p.keyboard.press('F8')
  await wait(380)
  result.debug = await p.innerText('#audioDebug')
  result.materialLabel = await p.innerText('#materialSummary')
  check('mass in lab', result.materialLabel.includes('175,68'))
  await p.screenshot({ path: 'artifacts/04B/developer.png' })
  check('developer', result.debug.includes('running') && (await p.isVisible('#audioDebug')))
  await p.keyboard.press('F8')
  check('hidden', !(await p.isVisible('#audioDebug')))
  await click('back')
  await wait(250)
  check('return to title', !(await get()).enabled)
  check('offline', !result.errors.length && !result.external.length)
  result.status = 'PASS'
} finally {
  save()
  await browser.close()
}
