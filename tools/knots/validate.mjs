import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { Session } from '../../src/physics/session.ts'
import { Stability, classify } from '../../src/lessons/validator.ts'
import { Mission } from '../../src/lessons/engine.ts'
import assert from 'node:assert/strict'
const dir = 'results/04D/',
  ids = ['K01', 'K02']
function verify(file) {
  const raw = JSON.parse(readFileSync(dir + file)),
    { plan, log = raw, x } = raw
  const sim = new Session({
    state: log.initial,
    serial: 0,
    stats: { lost: 0, D: 0, maxDepth: 0, slideLoss: 0, peakSpeed: 0, peakStrain: 0, totalWork: 0 },
  })
  const watches = ids.map((k) => new Stability())
  const mission = plan ? null : new Mission(file.slice(0, 3), 'learn', { save() {} })
  const updates = [],
    rates = [],
    events = []
  let i = 0
  while (sim.r.ticks < log.end) {
    const t = sim.r.ticks
    if (log.events[i]?.tick === t) sim.apply(log.events[i++].input)
    sim.step(null)
    const input = log.events[i - 1].input
    if (mission?.observe(sim.r, input, log)) events.push([sim.r.ticks, mission.index])
    if (t % 78 && t + 1 < log.end) continue
    for (const [j, w] of watches.entries()) {
      const held = !!(input.grip || input.dual?.right)
      if (w.update(sim.r.x, sim.r.ticks, held, ids[j])) {
        updates.push([j, sim.r.ticks, w.result.status])
        rates.push(w.result.ms)
      }
    }
  }
  if (x) assert.deepEqual(Array.from(sim.r.x), x)
  const tag = plan?.tag ?? file
  const outcomes = ids.map((id, j) => {
    const q = watches[j].result,
      yes = tag.startsWith(id)
    const ok = updates.some((a) => a[0] === j && a[2] === 'CORRECT')
    return {
      id,
      yes,
      ...q,
      score: ok ? (yes ? 'TP' : 'FP') : q.status === 'UNKNOWN' ? 'UNKNOWN' : yes ? 'FN' : 'TN',
    }
  })
  return {
    tag,
    outcomes,
    rates,
    events,
    steps: mission?.steps.length,
    completed: mission?.complete,
    updates,
  }
}
if (isMainThread) {
  const files = [...ids.map((k) => k + '.json'), ...readdirSync(dir + 'corpus').map((f) => 'corpus/' + f)],
    trials = []
  let index = 0
  await Promise.all(
    Array.from(
      { length: 4 },
      () =>
        new Promise((ok, bad) => {
          const w = new Worker(new URL(import.meta.url))
          function next() {
            if (index >= files.length) {
              w.terminate()
              ok()
            } else w.postMessage(files[index++])
          }
          w.on('message', (m) => {
            trials.push(m)
            console.log(m.tag, m.outcomes.map((q) => q.score).join(' '), m.events.length, m.steps ?? '')
            next()
          })
          w.on('error', bad)
          next()
        }),
    ),
  )
  const scored = trials.filter((m) => !m.steps)
  const times = scored.flatMap((m) => m.rates).sort((a, b) => a - b)
  const summary = ids.map((id, j) => {
    const q = scored.map((m) => m.outcomes[j]),
      tp = q.filter((a) => a.score === 'TP').length
    return {
      id,
      ...Object.fromEntries(
        ['TP', 'FP', 'TN', 'FN', 'UNKNOWN'].map((k) => [k, q.filter((a) => a.score === k).length]),
      ),
      positive: q.filter((a) => a.yes).length,
      negative: q.filter((a) => !a.yes).length,
      unknownFraction: q.filter((a) => a.score === 'UNKNOWN').length / q.length,
      recall: tp / q.filter((a) => a.yes).length,
    }
  })
  const timeMs = {
    n: times.length,
    median: times[times.length >> 1],
    p95: times[Math.floor(times.length * 0.95)],
  }
  console.log(JSON.stringify({ summary, timeMs }))
  writeFileSync(dir + 'validation.json', JSON.stringify({ summary, timeMs, trials }, null, 2))
} else parentPort.on('message', (file) => parentPort.postMessage(verify(file)))
