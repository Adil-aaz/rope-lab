import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { compile } from '../dual/plans.mjs'
import { K01 } from './plans.mjs'
import { trial } from '../feel/plans.mjs'
const long = process.argv.includes('--long'),
  viewport = { width: 1366, height: 768 }
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const data = { viewport, quality: 'Medium', errors: [], rows: [] }
const save = () =>
  writeFileSync('results/04D/' + (long ? 'long' : 'perf') + '.json', JSON.stringify(data, null, 2))
const pattern = [
  [140, 'L', 15],
  [100, 'R', 96],
  ...Array.from({ length: long ? 3400 : 80 }, (_, i) => [
    180,
    'R',
    Math.round(140 + 90 * Math.sin(i * 0.13)),
    Math.round(80 + 42 * Math.cos(i * 0.26)),
    Math.round(310 + 40 * Math.sin(i * 0.13)),
  ]),
]
const summarize = (a) => {
  if (!a.length) return null
  const q = [...a].sort((a, b) => a - b)
  return { n: q.length, median: q[q.length >> 1], p95: q[Math.ceil(0.95 * q.length) - 1], max: q.at(-1) }
}
try {
  for (const variant of long ? ['C'] : ['A-prime', 'B', 'C', 'D']) {
    const isA = variant === 'A-prime'
    const html = isA ? 'artifacts/Rope-04B.html' : 'dist/Rope-04D.html'
    const page = await browser.newPage({ viewport, offline: true })
    page.on('pageerror', (e) => data.errors.push(e.message))
    await page.goto(pathToFileURL(html).href + '?inspect&test' + (variant === 'D' ? '&profileGhost' : ''))
    await page.evaluate(() =>
      localStorage.setItem(
        'rope.workshop.04a',
        JSON.stringify({ quality: 'Medium', done: true, enabled: true }),
      ),
    )
    await page.reload()
    if (isA) await page.click('#enter')
    else {
      await page.click(variant === 'B' ? '#tasks' : '#train')
      await page.click('#K01')
    }
    await page.waitForFunction(() => window.ropeTiming().ticks > 1900)
    for (const scenario of long ? ['continuous'] : ['normal', 'dense']) {
      const plan =
        isA && scenario === 'dense'
          ? trial(6)
          : compile(scenario === 'dense' ? [...K01.slice(0, -1), [1, 'L'], [6100, 'R']] : pattern)
      const recording = await page.evaluate(
        async ({ plan, long, scenario, isA }) => {
          const frame = () => new Promise((r) => requestAnimationFrame(r))
          const gl = document.querySelector('#view canvas').getContext('webgl2')
          const originals = {},
            calls = []
          let count = 0
          for (const name of [
            'drawElements',
            'drawArrays',
            'drawArraysInstanced',
            'drawElementsInstanced',
          ]) {
            originals[name] = gl[name]
            gl[name] = function (...args) {
              count++
              return originals[name].apply(this, args)
            }
          }
          window.ropeQueue(plan.commands, plan.end)
          let q = window.ropeTiming(),
            t0 = performance.now(),
            prev = t0,
            t = t0,
            first = 0,
            now = t0
          const dt = [],
            heap = [],
            intervals = []
          let skip = scenario === 'dense' ? (isA ? 4287 : plan.end - 6100) : 480,
            lim = performance.now() + (long ? 335 : 140) * 1000
          let mark = 0,
            last = 0
          while (q.ticks < plan.end) {
            await frame()
            t = performance.now()
            q = window.ropeTiming()
            if (document.querySelector('#status').textContent !== 'Расчёт' || t > lim)
              throw Error(document.querySelector('#note').textContent + ' ' + q.ticks)
            if (skip) {
              if (q.ticks < skip) {
                count = 0
                continue
              }
              skip = 0
              t0 = prev = t
              first = last = q.ticks
              count = 0
              continue
            }
            if (t > prev) dt.push(t - prev)
            calls.push(count)
            count = 0
            prev = t
            if (t - t0 >= mark) {
              const m = performance.memory?.usedJSHeapSize
              heap.push([Math.round(t - t0), m, q.ticks])
              mark += long ? 5000 : 500
              last = q.ticks
            }
            if (long && t - t0 >= 300000) break
          }
          for (const name in originals) gl[name] = originals[name]
          const m = q.mission
          return {
            first,
            end: q.ticks,
            duration: t - t0,
            dt,
            calls,
            heap,
            accepted: q.acceptedSubsteps,
            retries: q.rejectedAttempts,
            ack: window
              .ropeAck()
              .filter((row) => row[1] >= first && row[4] >= 0)
              .map((row) => row[4]),
            bytes: long ? null : window.ropeBytes(),
            guide: m?.guideMs / m?.frames,
            observe: m?.observeMs,
            check: m?.checkMs,
            checks: m?.checks,
            audio: window.ropeAudio().enabled,
            backend: document.querySelector('#code').innerText,
          }
        },
        { plan, long, scenario, isA },
      )
      const { dt, calls, ack, bytes, ...rest } = recording
      const row = {
        variant,
        scenario,
        html: createHash('sha256').update(readFileSync(html)).digest('hex'),
        ...rest,
        rate: (rest.end - rest.first) / 1.92 / rest.duration,
        medianFPS: 1000 / summarize(dt).median,
        frameMs: summarize(dt),
        calls: summarize(calls),
        responseMs: summarize(ack),
        state: bytes && createHash('sha256').update(new Uint8Array(bytes)).digest('hex'),
      }
      console.log(variant, scenario, row.duration, row.medianFPS, row.rate, row.responseMs?.p95)
      data.rows.push(row)
      save()
    }
    await page.close()
  }
} catch (e) {
  data.errors.push(e.message)
  console.error(e.message)
  process.exitCode = 1
} finally {
  save()
  await browser.close()
}
