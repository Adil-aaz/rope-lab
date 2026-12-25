// Additional out-of-catalogue controls. A loose helical coil with monotonic
// height is initially unknotted. Compress it in-plane with two real hands.
import { bench } from '../../src/physics/manipulation.ts'
import { workshopMaterial } from '../../src/physics/materials.ts'
import { checkpoint, controls, actions } from '../../src/physics/session.ts'
import { Stability } from '../../src/lessons/validator.ts'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const results = []
for (let seed = 903; seed < 907; seed++) {
  let state = seed
  function rand() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const { r, c } = bench('dual', 96, workshopMaterial())
  const turns = 3.5 + rand() * 1.6,
    angle = (2 * Math.PI * turns) / r.n,
    dy = (0.014 * turns) / r.n,
    base = rand() * 2 * Math.PI
  const R = Math.sqrt(r.l * r.l - dy * dy) / (2 * Math.sin(angle / 2))
  for (let i = 0; i <= r.n; i++)
    r.x.set([R * Math.cos(angle * i + base), 0.006 + dy * i, R * Math.sin(angle * i + base)], 3 * i)
  const log = { initial: checkpoint(r, c, 0).state, events: [], end: 0 }
  let peak = 0
  const checks = ['K01', 'K02'].map(() => new Stability())
  const snapshots = []
  function run(count, held) {
    const input = controls(r, c, null, c.generation.Left)
    log.events.push({ tick: r.ticks, input, actions: actions(log.events.at(-1)?.input, input) })
    for (let j = 0; j < count; j++) {
      c.advance(r)
      peak = Math.max(peak, c.count)
      if (!(r.ticks % 81)) {
        checks.forEach((s, i) => s.update(r.x, r.ticks, held, i ? 'K02' : 'K01'))
        if (!held) snapshots.push(checks.map((s) => s.result.status))
      }
    }
  }
  c.grab(r, 0, 'Left')
  c.grab(r, 96, 'Right')
  run(120, true)
  for (let j = 0; j < 3; j++) {
    for (const side of ['Left', 'Right'])
      c.move([0.08 * (rand() - 0.5), 0.006 + rand() * 0.03, 0.08 * (rand() - 0.5)], side)
    run(200, true)
  }
  c.release('Left')
  c.release('Right')
  run(970, false)
  log.end = r.ticks
  const row = {
    seed,
    turns,
    log,
    peak,
    contacts: c.count,
    retries: c.retries,
    snapshots,
    outcome: checks.map((s) => s.result),
  }
  results.push(row)
  console.log(
    seed,
    row.peak,
    row.contacts,
    row.outcome.map((q) => q.status),
  )
  writeFileSync('results/04D/random-bunch.json', JSON.stringify(results))
  assert.ok(!snapshots.flat().includes('CORRECT') && peak > 3)
}
