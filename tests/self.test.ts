import test from 'node:test'
import assert from 'node:assert/strict'
import { studyC } from '../tools/checks02c.ts'
import { Closest, Pairs } from '../src/physics/pairs.ts'
import { sceneC } from '../src/physics/selfScenes.ts'
import { Pair } from '../src/physics/self.ts'

const results = studyC()
for (const { n, tests } of results.runs)
  for (const [id, data] of Object.entries(tests))
    test('02C ' + id + ' · N=' + n, () => assert.ok(data.pass, JSON.stringify(data)))
for (const id of ['T10', 'T11', 'T12'] as const)
  test('02C ' + id, () => assert.ok(results[id].pass, JSON.stringify(results[id])))

test('Segment distance: parallel, skew, coincident, tiny, collapsed and endpoint', () => {
  const f = new Closest()
  const check = (points: number[], d: number) => {
    assert.ok(Math.abs(f.measure(new Float64Array(points), 0, 2) - d) < 1e-13)
    assert.ok(Math.abs(Math.hypot(f.nx, f.ny, f.nz) - 1) < 1e-12)
  }
  check([0, 0, 0, 1, 0, 0, 0.5, 0, 0, 2, 0, 0], 0)
  check([0, 0, 0, 1, 0, 0, 2, 1, 0, 0.5, 1, 0], 1)
  check([0, 0, 0, 1, 0, 0, 0, -1e-9, 0.01, 1, 1e-9, 0.01], 0.01)
  check([0, 0, 0, 1, 0, 0, 0, -1e-9, 0, 1, 1e-9, 0], 0)
  assert.ok(Math.abs(f.s - 0.5) < 1e-9 && Math.abs(f.t - 0.5) < 1e-9)
  check([0, 0, 0, 1e-8, 0, 0, 5e-9, -1e-8, 0, 5e-9, 1e-8, 0], 0)
  check([0, 0, 0, 0, 0, 0, 0, -1, 1, 0, 1, 1], 1)
  check([0, 0, 0, 1, 0, 0, 2, 1, 0, 2, 2, 0], Math.SQRT2)
})
test('First nonlocal pair retained, shared vertices excluded, swept-only hit found', () => {
  for (const [l, min] of [
    [0.015, 2],
    [0.0075, 3],
    [0.00375, 5],
  ]) {
    const old = new Float64Array(30),
      x = old.slice()
    old[2] = old[5] = 0.03
    x[2] = x[5] = -0.03
    const tree = new Pairs(9, l, 0.012)
    assert.ok(!tree.find(old, old, 0.012).includes(min))
    assert.ok(!tree.find(x, x, 0.012).includes(min))
    const keys = tree.find(old, x, 0.012)
    assert.ok(keys.includes(min))
    assert.ok(keys.every((k) => (k % 9) - Math.floor(k / 9) >= min))
  }
})
test('All four moving endpoints receive reciprocal mass-weighted impulses', () => {
  const { r } = sceneC('cross', 96),
    f = new Pair(),
    old = r.x.slice()
  r.pin(0, false)
  r.pin(96, false)
  f.s = 0.25
  f.t = 0.6
  f.nz = 1
  const dl = f.normal(r, 0, 95, 0.0001)
  for (const [k, b] of [
    [0, 0.75],
    [1, 0.25],
    [95, -0.4],
    [96, -0.6],
  ])
    assert.ok(Math.abs((r.x[3 * k + 2] - old[3 * k + 2]) * r.m[k] - dl * b) < 1e-18)
})
test('Reject invalid starts and impossible travel without advancing time', () => {
  const { r, c } = sceneC('cross', 96, 0)
  assert.throws(() => c.advance(r), /overlap/)
  c.repair(r)
  r.v[3] = 1000
  const before = r.x.slice()
  assert.throws(() => c.advance(r), /safe/)
  assert.deepEqual(r.x, before)
  assert.equal(r.time, 0)
})
