import { test } from 'node:test'
import assert from 'node:assert/strict'
import { at, bench } from '../src/physics/manipulation.ts'
import { sample } from '../src/physics/materials.ts'
import { Session, checkpoint, controls, actions, replay } from '../src/physics/session.ts'
import { capture, restore } from '../src/physics/replay.ts'
import { readFileSync } from 'node:fs'
import { frame, proof } from '../tools/dual/geometry.mjs'
const make = () => bench('dual')
test('G01,G02,L01 simultaneous links and free straight initial state', () => {
  const { r, c } = make()
  assert.deepEqual(r.mat, sample('Flexible'))
  assert.equal(r.n, 96)
  assert.equal(r.mat.EI, 1e-5)
  assert.equal(r.mat.diameter, 0.012)
  assert.equal(c.fixture.length, 0)
  for (let i = 0; i <= 96; i++) {
    assert.deepEqual(at(r, i), [(i - 48) * r.l, 0.006, 0])
    assert.ok(r.w[i] > 0)
  }
  assert.equal(c.grip, null)
  assert.equal(c.right, null)
  assert.ok(c.grab(r, 0) && c.grab(r, 96, 'Right'))
  c.move([-0.7, 0.1, 0.1])
  c.move([0.71, 0.08, -0.2], 'Right')
  c.advance(r)
  assert.ok(c.grip.force > 0 && c.right.force > 0 && r.x[1] > 0.006 && r.x[289] > 0.006)
  assert.equal(c.totalWork, c.workByHand.Left + c.workByHand.Right)
})
test('G03 release and regrab preserve opposite hand state', () => {
  const { r, c } = make()
  c.grab(r, 10.4)
  c.grab(r, 61.7, 'Right')
  const keep = c.right
  c.release()
  assert.equal(c.grip, null)
  c.grab(r, 96)
  assert.equal(c.right, keep)
  assert.equal(c.right.segment, 61)
  assert.equal(c.grip.t, 1)
  const s = capture(r, c, c.mode),
    p = restore(s)
  assert.deepEqual(capture(p.r, p.c, p.c.mode), s)
})
test('G06 reject overlapping grips by material distance, allow close distinct points', () => {
  const { r, c } = make()
  c.grab(r, 48)
  for (const u of [48, 48.2, NaN, Infinity, -1, 97]) assert.equal(c.grab(r, u, 'Right'), false)
  assert.ok(c.grab(r, 48.45, 'Right'))
  const goal = c.right.goal.slice()
  c.move([NaN, 1, 0], 'Right')
  assert.deepEqual(c.right.goal, goal)
  c.move([-0.5, 0.24, 0])
  c.move([0.5, 0.18, 0], 'Right')
  for (let j = 0; j < 256; j++) {
    c.advance(r)
    assert.ok(c.force <= 2.2 + 1e-12 && c.maxDepth <= 0.0003 && c.bound > 0)
  }
})
test('G07 label symmetry for two interior links, exchange goals and cross', () => {
  const a = make(),
    b = make()
  for (const [i, { r, c }] of [a, b].entries()) {
    const [l, h] = i ? ['Right', 'Left'] : ['Left', 'Right']
    c.grab(r, 31.3, l)
    c.grab(r, 66.1, h)
    c.move([0.08, 0.14, 0.05], l)
    c.move([-0.08, 0.15, -0.06], h)
  }
  for (let j = 0; j < 800; j++) {
    a.c.advance(a.r)
    b.c.advance(b.r)
    assert.deepEqual(a.r.x, b.r.x)
    assert.deepEqual(a.r.v, b.r.v)
  }
  assert.deepEqual(a.c.grip.goal, b.c.right.goal)
  assert.equal(a.c.workByHand.Left, b.c.workByHand.Right)
})
test('G05,G10,E03 failed solve restores both targets, reactions, work and velocity', () => {
  const { r, c } = make()
  c.grab(r, 0)
  c.grab(r, 96, 'Right')
  c.move([-0.6, 0.2, 0.2])
  c.move([0.6, 0.2, -0.2], 'Right')
  c.advance(r)
  const before = capture(r, c, c.mode)
  const finish = c.finish.bind(c)
  c.finish = () => {
    finish(r)
    throw Error('forced failure')
  }
  assert.throws(() => c.advance(r))
  assert.deepEqual(capture(r, c, c.mode), before)
  assert.ok(c.retries > 0)
})
test('D02 checkpoint continuation preserves independently slewed hands', () => {
  const { r, c } = make()
  c.grab(r, 15)
  c.grab(r, 67, 'Right')
  c.move([-0.47, 0.06, -0.1])
  c.move([0.36, 0.205, 0], 'Right')
  for (let i = 0; i < 160; i++) c.advance(r)
  const s = new Session(checkpoint(r, c, 1))
  const input = controls(r, c, null, 1)
  s.run(input, 96)
  for (let i = 0; i < 96; i++) c.advance(r)
  assert.deepEqual(s.r.x, r.x)
  assert.deepEqual(s.r.v, r.v)
  assert.deepEqual(s.c.workByHand, c.workByHand)
})
test('D01 snapshot events encode reset, separate grabs, moves and release both', () => {
  const { r, c } = make()
  const a = controls(r, c, null, 0)
  assert.equal(actions(undefined, a)[0].type, 'Reset')
  c.grab(r, 2)
  c.grab(r, 96, 'Right')
  const b = controls(r, c, null, 1)
  assert.deepEqual(
    actions(a, b)
      .filter((q) => q.type === 'Grab')
      .map((q) => q.hand),
    ['Left', 'Right'],
  )
  c.move([0.8, 0.1, 0], 'Right')
  assert.deepEqual(actions(b, controls(r, c, null, 1)), [
    { hand: 'Right', type: 'Move', goal: [0.8, 0.1, 0] },
  ])
  c.release()
  c.release('Right')
  assert.deepEqual(actions(b, controls(r, c, null, 2)), [{ hand: 'Both', type: 'Release' }])
})
test('L03,L04 no evidence from collapsed or stationary aperture', () => {
  const { r } = make()
  const a = frame(r)
  r.ticks++
  assert.equal(proof([a, frame(r)]).status, 'UNKNOWN')
})
test('L02–L06 replay from straight rope crosses a nondegenerate aperture once', () => {
  const log = JSON.parse(readFileSync('results/replay-threading-03e.json'))
  assert.ok(log.initial.w.every((w) => w > 0))
  const s = replay({ ...log, end: 4990, events: log.events.filter((q) => q.tick <= 4990) })
  const frames = [frame(s.r)]
  for (let i = 4990; i < 5078; i++) {
    for (const e of log.events.filter((q) => q.tick === i)) s.apply(e.input)
    s.step(null)
    frames.push(frame(s.r))
  }
  const result = proof(frames)
  assert.equal(result.status, 'PASS')
  assert.equal(result.hits.length, 1)
  assert.ok(s.c.maxDepth <= 0.0003 && s.c.bound > 0 && s.c.minLength > 0.5 * s.r.l)
})
