// Change only the dwell after releasing each grip. Neither the subsequent
// material coordinates nor the world-space goals follow the displaced rope.
import { readFileSync, writeFileSync } from 'node:fs'
import { Session } from '../../src/physics/session.ts'
import { at, dist } from '../../src/physics/manipulation.ts'
import { frame, proof } from './geometry.mjs'
import assert from 'node:assert/strict'
const log = JSON.parse(readFileSync('results/replay-threading-03e.json'))
const results = []
for (const delay of [1, 96, 240, 480, 960, 1920]) {
  const sim = new Session({
    state: log.initial,
    serial: 0,
    stats: { lost: 0, D: 0, maxDepth: 0, slideLoss: 0, peakSpeed: 0, peakStrain: 0, totalWork: 0 },
  })
  const { r, c } = sim
  const events = structuredClone(log.events)
  const waits = events.filter((e) => e.actions.some((a) => a.type === 'Release')).map((e) => e.tick)
  assert.deepEqual(waits, [3175, 4287])
  const extra = delay - 1,
    shift = extra * 2
  for (const event of events) event.tick += extra * waits.filter((t) => t < event.tick).length
  const frames = [],
    drift = []
  let error = null
  try {
    while (r.ticks < log.end + shift) {
      while (events[0]?.tick === r.ticks) {
        const event = events.shift()
        for (const a of event.actions)
          if (a.type === 'Grab' && event.tick > 3000) {
            const pos = at(r, a.u),
              target = (a.hand === 'Left' ? event.input.grip : event.input.dual.right).goal
            drift.push({ hand: a.hand, u: a.u, tick: r.ticks, pos, target, distance: dist(pos, target) })
          }
        sim.apply(event.input)
      }
      sim.step(null)
      if (r.ticks >= 4990 + shift && r.ticks <= 5078 + shift) frames.push(frame(r))
    }
  } catch (e) {
    error = String(e)
  }
  const survey = frames.length === 89 ? proof(frames) : null
  const { frames: points, ...evidence } = survey ?? { status: 'UNKNOWN' }
  const safe =
    !error &&
    c.maxDepth <= 0.0003 &&
    c.maxTravel <= 0.003 &&
    c.minLength > 0.5 * r.l &&
    c.bound > 0 &&
    c.maxExcess <= 0.0005 * c.scale
  const row = {
    delay,
    seconds: delay / 1920,
    drift,
    end: r.ticks,
    error,
    depth: c.maxDepth,
    travel: c.maxTravel,
    min: c.minLength,
    bound: c.bound,
    strain: c.peakStrain,
    speed: c.peakSpeed,
    retries: c.retries,
    safe,
    evidence,
    before: points?.[0].signed,
    after: points?.at(-1).signed,
  }
  results.push(row)
  console.log(
    delay,
    safe,
    evidence.status,
    evidence.hits?.length,
    evidence.gap,
    drift.map((d) => d.distance),
    error,
  )
}
writeFileSync('results/regrip-03e.json', JSON.stringify(results, null, 2) + '\n')
assert.equal(results[0].evidence.status, 'PASS')
assert.ok(results.every((r) => r.safe))
