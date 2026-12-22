import test from 'node:test'
import assert from 'node:assert/strict'
import { studyD } from '../tools/checks02d.ts'
import { bench, at, dist } from '../src/physics/manipulation.ts'
const report = studyD()
for (const [id, data] of Object.entries(report.tests))
  test('02D ' + id, () => assert.ok(data.pass, JSON.stringify(data)))
test('02D N=96 motion bounds across all runs', () => assert.ok(report.pass, JSON.stringify(report.runs)))
test('Moving a pinned end requires explicit release and refreshes the bend factors', () => {
  const { r, c } = bench('hands')
  c.advance(r)
  c.anchor(r, 0, true)
  assert.equal(c.solver.last, null)
  assert.equal(c.grab(r, 0), false)
  c.anchor(r, 0, false)
  assert.ok(c.grab(r, 0))
  const old = at(r, 0)
  c.move([-4, 6, -2])
  for (let i = 0; i < 180; i++) {
    c.advance(r)
    assert.ok(c.force <= 2.2 + 1e-9)
  }
  assert.ok(dist(old, at(r, 0)) > 0.04)
})
test('Control cancellation preserves momentum, forces and positions on repeated release', () => {
  const { r, c } = bench('thread')
  for (const i of c.fixture) assert.equal(c.grab(r, i), false)
  assert.ok(c.grab(r, 71.3))
  c.move([0.2, 0.35, 0.06])
  for (let i = 0; i < 36; i++) c.advance(r)
  const x = r.x.slice(),
    v = r.v.slice(),
    f = r.force.slice()
  c.release()
  c.release()
  assert.deepEqual(r.x, x)
  assert.deepEqual(r.v, v)
  assert.deepEqual(r.force, f)
  assert.equal(c.grip, null)
})
