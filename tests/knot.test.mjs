import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as lib from '../src/physics/manipulation.ts'
import { capture, restore } from '../src/physics/replay.ts'
import { step } from '../src/physics/model.ts'
import { knot, stress } from '../tools/replay03b.mjs'
import { drop, threshold, kinetic, branches, slide, many, tighten } from '../tools/checks03b.mjs'

for (const n of [96, 192, 384]) {
  test('03B resumes rejected 03A state N=' + n, () => {
    const { state, baseline } = JSON.parse(
      readFileSync(new URL('../results/incident-' + n + '-03b.json', import.meta.url), 'utf8'),
    )
    assert.deepEqual(
      baseline.map((e) => e.k),
      [1, 2, 4, 8, 16, 32, 64, 128],
    )
    assert.ok(baseline.every((e) => e.ticks === state.ticks && (e.excess > e.limit || e.depth > 0.0003)))
    const { r, c } = restore(state)
    c.advance(r)
    assert.equal(r.ticks, state.ticks + 1)
    assert.ok(c.maxDepth <= 0.025 * r.mat.diameter && c.bound > 0 && c.maxExcess <= 0.0005 * c.scale)
  })
}

for (const check of [drop, threshold, kinetic, branches, slide, many, tighten]) {
  test('03B ' + check.name, () => {
    const result = check()
    assert.ok(result.pass, JSON.stringify(result))
    if (result.energy) assert.ok(result.energy.pass)
  })
}
test('03B overload passes the 03A failure at tick 2679', () => {
  const obj = knot(lib, 96),
    { r, c } = obj
  while (r.ticks < 2976) {
    stress(obj)
    c.advance(r)
  }
  assert.ok(c.maxDepth <= 0.025 * r.mat.diameter && c.bound > 0 && c.minLength > 0.5 * r.l)
  assert.ok(
    c.rejections.length &&
      c.rejections.every((e) => e.reason && e.k <= 128 && e.found >= e.active && e.retry > 0),
  )
})
function prepared() {
  const { r, c } = lib.bench('table')
  c.grab(r, 46)
  c.move([0.1, 0.22, 0.08])
  for (let i = 0; i < 24; i++) c.advance(r)
  return { r, c }
}
function state(r, c) {
  const s = c.support
  return JSON.stringify([
    r.x,
    r.v,
    r.old,
    r.stretch,
    r.bend,
    r.axis,
    r.time,
    r.ticks,
    r.lost,
    r.h,
    c.grip,
    c.work,
    c.totalWork,
    c.force,
    c.positive,
    c.D,
    c.slideLoss,
    c.hits,
    c.normalImpulse,
    c.stuck,
    c.sliding,
    c.traction,
    c.active,
    c.peakSpeed,
    c.simultaneous,
    c.minLength,
    s.load,
    s.D,
    s.active,
    s.traction,
    s.budgets,
    s.tangents,
    s.count,
  ])
}
test('03B terminal failure restores both contact systems and grip, keeps structured evidence', () => {
  const { r, c } = prepared()
  const before = state(r, c)
  const work = c.externalWork.bind(c)
  c.externalWork = () => work() - 10
  assert.throws(() => c.advance(r), /ΔE/)
  assert.equal(state(r, c), before)
  assert.deepEqual(
    c.rejections.map((e) => e.k),
    [1, 2, 4, 8, 16, 32, 64, 128],
  )
  for (const e of c.rejections) {
    assert.equal(e.reason, 'energy')
    assert.ok(
      e.excess > e.limit &&
        e.travel <= e.travelLimit &&
        e.depth <= e.depthLimit &&
        e.peakExcess >= e.excess,
    )
  }
  c.externalWork = work
  const clean = prepared()
  c.advance(r)
  clean.c.advance(clean.r)
  assert.equal(state(r, c), state(clean.r, clean.c))
})
test('03B single forced retry equals clean two-substep solve', () => {
  const build = () => {
    const { r, c } = lib.bench('hands')
    c.advance(r)
    c.grab(r, 48)
    c.move([0.05, 0.05, 0.02])
    return { r, c }
  }
  const { r, c } = build(),
    ref = build(),
    work = c.externalWork.bind(c)
  c.externalWork = () => work() - (r.h === 1 / 1920 ? 10 : 0)
  c.advance(r)
  assert.equal(c.substeps, 2)
  const a = ref.r,
    b = ref.c
  b.grip.slew(a.h)
  b.beginAttempt()
  a.h /= 2
  for (let i = 0; i < 2; i++) {
    step(a, b)
    b.finish(a)
  }
  assert.deepEqual(a.x, r.x)
  assert.deepEqual(a.v, r.v)
  assert.equal(a.lost, r.lost)
  assert.equal(b.work, c.work)
  assert.deepEqual(b.grip, c.grip)
  assert.equal(b.support.D, c.support.D)
  assert.deepEqual(b.support.tangents, c.support.tangents)
})
test('03B downloaded state repeats the next physical step', () => {
  const { r, c } = prepared()
  c.support.staticMu = 0.6
  c.support.kineticMu = 0.25
  const { r: a, c: b } = restore(JSON.parse(JSON.stringify(capture(r, c, 'table'))))
  c.advance(r)
  b.advance(a)
  assert.deepEqual(a.x, r.x)
  assert.deepEqual(a.v, r.v)
  assert.deepEqual(b.active, c.active)
  assert.equal(b.work, c.work)
})
test('03B independent coefficients and invalid input', () => {
  const { r, c } = lib.bench('hands')
  c.staticMu = c.kineticMu = 0
  c.advance(r)
  assert.equal(c.support.staticMu, 0.4)
  c.support.staticMu = 0.2
  assert.throws(() => c.advance(r), /surface/)
  c.support.staticMu = 0.4
  c.kineticMu = 0.1
  assert.throws(() => c.advance(r), /self/)
})
