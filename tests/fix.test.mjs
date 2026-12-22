import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Contact } from '../src/physics/contact.ts'
import { bendAngle } from '../src/physics/angle.ts'
import { bench } from '../src/physics/manipulation.ts'
import { sample } from '../src/physics/materials.ts'
import { install } from '../tools/fix/wasm.mjs'
import { digest } from '../tools/fix/trace.mjs'
import { restore } from '../src/physics/replay.ts'
import { cycle } from '../src/physics/bundle.ts'
const bytes = readFileSync(new URL('../tools/fix/plane.wasm', import.meta.url))
test('Unsigned bending angles across quadrant and reduction boundaries', () => {
  for (const sign of [1, -1])
    for (const x of [0, 0.00021758355391879292, 1])
      for (const y of [0, 0.000052954087813178815, 1e-16, 1e-9, 0.4375, 0.6875, 1.1875, 2.4375, 1e20]) {
        if (!x && !y) continue
        const exact = Math.atan2(y, sign * x)
        assert.ok(Math.abs(bendAngle(y, sign * x) - exact) <= 2 * Number.EPSILON * Math.max(1, exact))
      }
  assert.equal(bendAngle(0.000052954087813178815, 0.00021758355391879292), 0.23873237186615698)
})
test('Plane projection agrees with 03D horizontal plane under loading, sticking, sliding and release', () => {
  const { r } = bench('hands', 96, sample('Flexible'))
  const general = new Contact(96, { kind: 'floor' })
  const plane = new Contact(96, { kind: 'floor' })
  r.old.set(r.x)
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i <= r.n; i++) {
      r.x[3 * i + 1] = pass === 2 ? 0.008 : 0.00599
      r.x[3 * i] += i % 2 ? 1e-4 : 1e-7
    }
    const a = r.x.slice()
    // Reference 03D removes the previous normal ONLY for the unrotated floor.
    general.active.length = 0
    for (let i = 0; i <= r.n; i++) {
      const row = general.rows[i],
        j = 3 * i + 1,
        hit = general.queries.nodes[i]
      if (row.lambda) {
        r.x[j] -= r.w[i] * row.lambda
        general.budgets[j] = row.lambda = 0
      }
      if (r.x[j] >= 0.006 - 1e-14) continue
      hit.set(r.x[j], 0, 1, 0)
      general.push(r, i, hit, row, 0.006 - hit.d)
    }
    general.friction(r, pass === 3)
    const b = r.x.slice()
    r.x.set(a)
    plane.project(r, pass)
    assert.deepEqual(r.x, b)
    assert.deepEqual(plane.tangents, general.tangents)
    assert.deepEqual(plane.budgets, general.budgets)
    assert.equal(plane.load, general.load)
    assert.equal(plane.D, general.D)
  }
  assert.ok(plane.sliding && plane.stuck)
})
test('Experimental WASM preserves the rejection of fixed nodes below the floor', () => {
  const undo = install(Contact, bytes)
  try {
    const { r, c } = bench('hands')
    r.w[0] = 0
    r.x[1] = 0
    assert.throws(() => c.support.project(r, 0), /Fixed support/)
  } finally {
    undo()
  }
})
test('WASM and JS produce identical binary positions, velocities, multipliers and work under load', () => {
  const q = JSON.parse(readFileSync(new URL('../results/fixtures-fix.json', import.meta.url))).find(
    (q) => q.id === 6,
  )
  function run() {
    const { r, c } = restore(q.state),
      rows = []
    for (let i = 0; i < 32; i++) {
      r.force[3 * r.n] = -cycle(r.time)
      c.advance(r)
      rows.push([
        digest(r.x, r.v, c.support.budgets, c.support.tangents),
        c.support.D,
        c.support.traction,
        c.support.load,
        c.support.stuck,
        c.support.sliding,
        c.count,
        c.retries,
      ])
    }
    return rows
  }
  const expected = run(),
    undo = install(Contact, bytes)
  try {
    assert.deepEqual(run(), expected)
  } finally {
    undo()
  }
})
test('State digest distinguishes signed zero and adjacent floating point values', () => {
  const hash = (x) => digest(Float64Array.of(x))
  assert.notEqual(hash(0), hash(-0))
  assert.notEqual(hash(1), hash(1 + Number.EPSILON))
})
