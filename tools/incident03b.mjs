import { api, knot, stress } from './replay03b.mjs'
import { capture, restore } from '../src/physics/replay.ts'
import { writeFileSync } from 'node:fs'
import { metrics } from '../src/physics/metrics.ts'
import assert from 'node:assert/strict'

function repeat(state, immediate) {
  const { r, c } = restore(state)
  // Control with the old immediate removal of the entire inherited gap.
  // Both solvers retain all acceptance guards.
  if (immediate) c.allowance = () => 0
  const start = metrics(r)
  let error
  try {
    c.advance(r)
  } catch (e) {
    error = String(e)
  }
  return {
    immediate,
    error,
    k: c.substeps,
    time: r.time,
    depth: c.lastDepth,
    attempts: c.rejections,
    deltaK: metrics(r).kinetic - start.kinetic,
  }
}
const base = await api('a')
for (const n of [96, 192, 384]) {
  const obj = knot(base, n),
    { r, c } = obj
  let error
  try {
    while (r.ticks < 2976) {
      stress(obj)
      c.advance(r)
    }
  } catch (e) {
    error = String(e)
  }
  assert.match(error, /No safe self-contact step/)
  assert.ok(!c.grip)
  const state = capture(r, c, 'hands')
  // The archived constructor has a different module identity.
  state.bench = {
    mode: 'hands',
    floor: true,
    staticMu: c.support.staticMu,
    kineticMu: c.support.kineticMu,
    grip: null,
  }
  const baseline = c.rejections.slice(-8)
  const B = repeat(state, false),
    immediate = repeat(state, true)
  console.log(n, r.ticks, c.lastDepth, B.error ?? B.k, immediate.error ?? immediate.k)
  writeFileSync(
    'results/incident-' + n + '-03b.json',
    JSON.stringify({ state, error, baseline, priorDepth: c.lastDepth, B, immediate }) + '\n',
  )
}
