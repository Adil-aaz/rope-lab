import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, profiles } from '../src/physics/materials.ts'
import { material } from '../src/physics/model.ts'
import { bench } from '../src/physics/manipulation.ts'
import { samples, cycle, command } from '../src/physics/bundle.ts'
import { capture, restore } from '../src/physics/replay.ts'
import { bend, extend, sag, loops } from '../tools/material03c.mjs'
import { local, triple, M04 } from '../tools/contact03c.mjs'
import { stack, compression } from '../tools/bundle03c.mjs'

test('03C default solver and historical Standard retain the 03B profile', () => {
  assert.deepEqual(sample('Standard'), material)
  assert.deepEqual(bench('hands').r.mat, material)
  assert.deepEqual(
    Object.values(profiles).map((p) => p.EI),
    [0.00001, 0.0001, 0.0003],
  )
})
for (const name of Object.keys(profiles)) {
  test('03C analytical bend and extension ' + name, () => {
    assert.ok(bend(name, 0.0001).pass)
    assert.ok(extend(profiles[name].EA, 2).pass)
  })
}
test('03C pinned sag and free regrip on Flexible', () => {
  assert.ok(sag('Flexible', 0.36).pass)
  const q = loops('Flexible')
  assert.ok(q.pass && q.energy.pass)
})
test('03C three separate arms in contact', () => assert.ok(triple().pass))
test('03C independent friction sweep and reciprocal momentum', () => {
  assert.ok(local().every((q) => q.pass))
  assert.ok(M04().pass)
})
test('03C three turns, no missed BVH pairs', () => {
  const q = stack()
  assert.ok(q.pass && q.energy.pass)
})
test('03C loading and release preserve contact without permanent locks', () => {
  const q = compression(5)
  assert.ok(q.tighten && q.release && q.energy.pass)
})
test('03C loading schedule only supplies external force', () => {
  assert.deepEqual([0, 1.5, 2, 2.5, 3.5, 4.5, 10.5].map(cycle), [0, 1.5, 1.5, 0, 0, 1.5, 0])
  assert.equal(command('relax', 5), 0)
  assert.equal(command('tension', 5), 1.5)
  assert.equal(command('bundle', 1), 0)
})
for (const id of samples)
  test('03C ' + id + ' JSON restart with nonstandard material and grip', () => {
    const { r, c } = bench(id, 96, sample('Flexible'))
    c.staticMu = 0.5
    c.support.kineticMu = 0.1
    for (let i = 0; i < 24; i++) c.advance(r)
    assert.ok(c.grab(r, 50.25))
    c.move([0, 0.2, 0])
    r.force[288] = -command(id, 0.5)
    const data = JSON.parse(JSON.stringify(capture(r, c, id)))
    const { r: a, c: b } = restore(data)
    c.advance(r)
    b.advance(a)
    assert.deepEqual(a.mat, r.mat)
    assert.deepEqual(a.x, r.x)
    assert.deepEqual(a.v, r.v)
    assert.deepEqual(b.active, c.active)
    assert.equal(b.work, c.work)
    assert.deepEqual(b.rejections, c.rejections)
  })
test('03C journal replays a rejected attempt and restores the loaded state', () => {
  const { r, c } = bench('tension', 96, sample('Flexible'))
  c.advance(r)
  const before = capture(r, c, 'tension')
  const base = c.externalWork.bind(c)
  c.externalWork = () => base() - 1
  assert.throws(() => c.advance(r), /ΔE/)
  const dump = JSON.parse(JSON.stringify({ state: capture(r, c, 'tension'), rejections: c.rejections }))
  assert.deepEqual(dump.state, before)
  assert.equal(dump.rejections.length, 8)
  assert.ok(dump.rejections.every((q) => q.reason === 'energy' && q.excess > q.limit))
  const clean = restore(dump.state)
  clean.c.advance(clean.r)
  c.externalWork = base
  c.advance(r)
  assert.deepEqual(r.x, clean.r.x)
})
