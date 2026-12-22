import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Pair } from '../src/physics/self.ts'
import { Closest } from '../src/physics/pairs.ts'
import { bench } from '../src/physics/manipulation.ts'
import { sample } from '../src/physics/materials.ts'
import { Session, checkpoint, replay, controls } from '../src/physics/session.ts'
import { stand, energy } from '../tools/energy03d.mjs'

test('03D old normals cannot mask a new contact or a grazing pair', () => {
  const f = new Pair(),
    x = new Float64Array([0, 0, 0, 1, 0, 0, 0, 0.02, 0, 1, 0.02, 0])
  f.measure(x, 0, 2)
  assert.ok(f.separated(x, 0, 6, 0.012))
  for (const h of [0.012, 0.011, 0.001, 0, -0.02]) {
    x[10] = h
    assert.equal(f.separated(x, 0, 6, 0.012), false)
  }
})
test('03D projection certificate agrees with independent full scan under motion', () => {
  const f = new Pair(),
    full = new Closest()
  let seed = 7486,
    certified = 0,
    near = 0
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5
  for (let n = 0; n < 20000; n++) {
    const x = Float64Array.from({ length: 12 }, () => random() * 0.06)
    f.measure(x, 0, 2)
    for (let i = 0; i < x.length; i++) x[i] += random() * 0.008
    const d = full.measure(x, 0, 2)
    if (d <= 0.012) near++
    if (f.separated(x, 0, 6, 0.012)) {
      certified++
      assert.ok(d > 0.012)
    }
  }
  assert.ok(near > 1000 && certified > 1000)
})
test('03D command replay survives changes of batch size, pause, anchor, friction and load', () => {
  const { r, c } = bench('tension', 96, sample('Flexible'))
  const init = checkpoint(r, c, 0)
  let sim = new Session(init)
  const log = { initial: init.state, events: [], end: 0 }
  for (let i = 0; i < 5; i++) {
    if (i === 1) {
      sim.c.grab(sim.r, 64.3)
      sim.c.move([0.04, 0.06, 0.03])
    }
    if (i === 2) sim = new Session(checkpoint(sim.r, sim.c, 1))
    if (i === 3) {
      sim.c.release()
      sim.c.anchor(sim.r, 0, false)
      sim.c.kineticMu = 0.2
    }
    const input = controls(sim.r, sim.c, i < 3 ? null : 0.65, i === 0 ? 0 : i < 3 ? 1 : 2)
    log.events.push({ tick: sim.r.ticks, input })
    const reply = sim.run(input, 16 + i)
    assert.equal(reply.error, '')
  }
  log.end = sim.r.ticks
  const other = replay(JSON.parse(JSON.stringify(log)))
  assert.deepEqual(other.r.x, sim.r.x)
  assert.deepEqual(other.r.v, sim.r.v)
  assert.equal(other.c.slideLoss, sim.c.slideLoss)
  assert.throws(() => replay({ ...log, end: -1 }), /Invalid end/)
})
test('03D budget only yields after a complete guarded step', () => {
  const { r, c } = bench('turns')
  const sim = new Session(checkpoint(r, c, 0))
  const q = sim.run(controls(r, c, null, 0), 32, 0)
  c.advance(r)
  assert.equal(q.rope.ticks, 1)
  assert.deepEqual(q.rope.x, r.x)
})
test('03D signed work closes with normal contact, friction and grip', async () => {
  const lib = await stand(4)
  for (const id of ['E04', 'E06', 'E07']) {
    const q = energy(lib, id)
    assert.ok(q.pass)
    assert.ok(Math.abs(q.discrepancy) < 1e-9)
    assert.ok(id === 'E04' ? q.sum.plane < 0 : id === 'E06' ? q.sum.tangent < 0 : q.sum.grip > 0)
  }
})
