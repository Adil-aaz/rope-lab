import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { bench } from '../src/physics/manipulation.ts'
import { workshopMaterial } from '../src/physics/materials.ts'
import { openBend } from '../src/lessons/start.ts'
import { classify, crossings, Stability } from '../src/lessons/validator.ts'
import { Progress } from '../src/lessons/progress.ts'
import { Mission } from '../src/lessons/engine.ts'
import { Session, checkpoint, controls } from '../src/physics/session.ts'
import { capture } from '../src/physics/replay.ts'
import { knots } from '../src/lessons/catalog.ts'
const get = (f) => JSON.parse(readFileSync(f, 'utf8'))
const sample = (k) => get('results/04D/corpus/' + k + '.json')
test('Unstrained open U, no anchor, no intersection, unchanged revision 401', () => {
  const { r, c } = bench('dual', 96, workshopMaterial())
  openBend(r)
  assert.equal(r.mat.revision, 401)
  assert.equal(c.grip, null)
  assert.equal(c.right, null)
  assert.ok(r.w.every((v) => v > 0))
  assert.equal(crossings(r.x).length, 0)
  for (let i = 3; i < r.x.length; i += 3)
    assert.ok(Math.abs(Math.hypot(r.x[i] - r.x[i - 3], r.x[i + 2] - r.x[i - 1]) - r.l) < 1e-12)
})
test('The ghost data covers one complete pair of real recordings', () => {
  const data = get('src/lessons/ghost.json')
  for (const [k, v] of Object.entries(knots)) {
    const log = get('results/04D/' + k + '.json')
    assert.equal(data[k].t.length, v.steps.length)
    assert.equal(data[k].t.at(-1), log.end)
    assert.equal(data[k].frames.length, Math.floor(log.end / 76))
    assert.ok(data[k].frames.every((q) => q.length === 291))
  }
})
for (const k of ['K01', 'K02']) {
  test(k + ' held, then released, re-gripped and released again', () => {
    const { x } = sample(k + '-0'),
      s = new Stability()
    s.update(x, 0, true, k)
    s.update(x, 90, false, k)
    s.update(x, 320, false, k)
    assert.equal(s.result.status, 'IN_PROGRESS')
    s.update(x, 480, true, k)
    s.update(x, 570, false, k)
    s.update(x, 940, false, k)
    assert.equal(s.result.status, 'IN_PROGRESS')
    s.update(x, 1300, false, k)
    assert.equal(s.result.status, 'CORRECT')
  })
  test(k + ' classifies the independent physical holdout, including mirror and changed pull', () => {
    let positives = 0,
      correct = 0,
      negatives = 0
    for (const f of readdirSync('results/04D/corpus')) {
      const { x, plan } = get('results/04D/corpus/' + f),
        before = x.slice(),
        q = classify(x, k)
      assert.deepEqual(x, before)
      if (plan.tag.startsWith(k)) {
        positives++
        if (q.status === 'CORRECT') correct++
      } else {
        negatives++
        assert.notEqual(q.status, 'CORRECT', f)
      }
    }
    assert.ok(positives >= 10 && negatives >= 20 && correct / positives >= 0.9)
  })
}
test('Reject missing coordinates, collapsed axes and uncertain closures', () => {
  for (const x of [[], [NaN], new Array(291).fill(1), sample('bundle-0').x])
    assert.equal(classify(x, 'K01').status, 'UNKNOWN')
})
test('Mastery requires two independent actions, replay timing changes are ignored', () => {
  const storage = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) },
  })
  try {
    const p = new Progress(),
      k = 'K01'
    const log = sample('K01-0').log
    assert.equal(p.rank(k), 0)
    p.save(k)
    assert.equal(p.rank(k), 1)
    p.save(k, log, true)
    assert.equal(p.rank(k), 2)
    p.save(k, log)
    assert.equal(p.rank(k), 3)
    log.events.forEach((a) => (a.tick += 120))
    p.save(k, log)
    assert.equal(p.rank(k), 3)
    const stored = new Progress()
    assert.equal(stored.rank(k), 3)
    stored.save(k, sample('K01-2').log)
    assert.equal(new Progress().rank(k), 4)
    const m = new Mission('K02', 'practice', stored)
    assert.equal(m.assisted, false)
    m.help(1)
    m.help(0)
    assert.equal(m.assisted, true)
  } finally {
    delete globalThis.localStorage
  }
})
test('Checkpoint with two grips, material, adaptive state and active velocity reproduces the continuation', () => {
  const { r, c } = bench('dual', 96, workshopMaterial())
  openBend(r)
  c.grab(r, 15, 'Left')
  c.grab(r, 96, 'Right')
  c.move([0.13, 0.091, 0.36], 'Right')
  for (let i = 0; i < 87; i++) c.advance(r)
  const snap = checkpoint(r, c, 2),
    sim = new Session(structuredClone(snap))
  assert.deepEqual(capture(sim.r, sim.c, 'dual'), snap.state)
  const before = controls(r, c, null, 2)
  sim.apply(before)
  for (let i = 0; i < 140; i++) {
    sim.step(null)
    c.advance(r)
  }
  assert.deepEqual(r.x, sim.r.x)
  assert.deepEqual(r.v, sim.r.v)
  assert.deepEqual(controls(sim.r, sim.c, null, 2), before)
})
test('An observer or a synthetic input cannot promote an incomplete mission', () => {
  const { r, c } = bench('dual', 96, workshopMaterial())
  openBend(r)
  const saved = []
  const m = new Mission('K01', 'challenge', {
    save(k, log) {
      if (log) saved.push(k)
    },
  })
  const input = controls(r, c, null, 0)
  for (let i = 1; i < 12; i++) {
    r.ticks = 100 * i
    m.observe(r, input, { events: [] })
  }
  assert.equal(m.complete, false)
  assert.equal(m.index, 0)
  assert.equal(saved.length, 0)
  m.rewind(0, 0, 0)
  assert.equal(m.assisted, true)
})
