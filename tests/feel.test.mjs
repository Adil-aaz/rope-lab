import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bench } from '../src/physics/manipulation.ts'
import { workshopMaterial, sample } from '../src/physics/materials.ts'
import { Session, controls, checkpoint } from '../src/physics/session.ts'
import { metrics } from '../src/physics/metrics.ts'
import { Acoustics } from '../src/physics/sound.ts'
import { apply, trial } from '../tools/feel/plans.mjs'

test('M02 unchanged classic and calibrated geometry', () => {
  const a = workshopMaterial(true),
    b = workshopMaterial()
  assert.deepEqual(a, sample('Flexible'))
  const x = bench('dual', 96, a),
    y = bench('dual', 96, b)
  assert.deepEqual(x.r.x, y.r.x)
  assert.equal(y.r.mat.revision, 401)
  for (const [s, k] of [
    [x, 170],
    [y, 230],
  ]) {
    s.c.grab(s.r, 0)
    assert.equal(s.c.grip.stiffness, k)
    assert.equal(s.c.grip.limit, 2.2)
    assert.equal(s.r.h, 1 / 1920)
  }
})
test('M03/M05/M06 direct force and unloading', () => {
  const { r, c } = bench('dual', 96, workshopMaterial())
  r.gravity = 0
  c.floorEnabled = false
  for (const f of [2.2, 0]) {
    r.force[0] = -f
    r.force[288] = f
    for (let i = 0; i < 1440; i++) {
      c.advance(r)
      if (i >= 1344)
        assert.ok(
          Math.abs(metrics(r).length / r.mat.length - 1 - f / r.mat.EA) <
            (f ? (0.05 * f) / r.mat.EA : 0.0005),
        )
    }
  }
})
test('E09 checkpoint within recovery window keeps half-steps', () => {
  const { r, c } = bench('dual', 96, workshopMaterial())
  c.refinedUntil = 8
  const s = new Session(checkpoint(r, c, 0))
  for (let i = 0; i < 10; i++) {
    c.advance(r)
    s.step(null)
    assert.equal(s.c.substeps, i < 8 ? 2 : 1)
    assert.deepEqual(r.x, s.r.x)
    assert.deepEqual(r.v, s.r.v)
  }
})
test('A01 silent while holding, generation only once per requested batch', () => {
  const { r, c } = bench('dual', 96, workshopMaterial())
  c.grab(r, 17)
  const s = new Session(checkpoint(r, c, 1)),
    cmd = controls(r, c, null, 1)
  const a = s.run(cmd, 32, Infinity, false, true, 1)
  assert.ok(a.audio.voices[0][0] > 0)
  assert.equal(s.run(cmd, 32, Infinity, false, true).audio.voices[0][0], 0)
  assert.equal(s.run(cmd, 32, Infinity, false, false).audio, null)
})
test('A09/A10 static and null batches', () => {
  const { r, c } = bench('dual', 96, workshopMaterial())
  const s = new Session(checkpoint(r, c, 0)),
    cmd = controls(r, c, null, 0)
  assert.equal(s.run(cmd, 0, Infinity, false, true).audio, null)
  assert.ok(s.run(cmd, 1940, Infinity, false, true).audio.voices.every((v) => v[0] === 0))
})
test('A07 physical drop yields increasing response with speed', () => {
  const drop = (v) => {
    const { r, c } = bench('dual', 96, workshopMaterial())
    r.x[1] += 0.00004
    r.v[1] = -v
    const meter = new Acoustics()
    c.advance(r)
    meter.observe(r, c, true, true, 0)
    return meter.packet.voices[6][0]
  }
  assert.equal(drop(0.1), 0)
  assert.ok(drop(0.5) > drop(0.2) && drop(0.2) > 0)
})
for (const classic of [true, false])
  test('A15 byte equality across retrying contact, audio on/off ' + classic, () => {
    const { r, c } = bench('dual', 96, workshopMaterial(classic))
    const a = new Session(checkpoint(r, c, 0)),
      b = new Session(checkpoint(r, c, 0))
    const { commands, end } = trial('loosen')
    const found = new Set()
    while (a.r.ticks < end) {
      const i = a.r.ticks
      while (commands[0]?.tick === i) apply(c, r, commands.shift())
      const cmd = controls(r, c, null, c.generation.Left)
      const n = Math.min((commands[0]?.tick ?? end) - i, 23)
      const off = a.run(cmd, n, Infinity, false),
        on = b.run(cmd, n, Infinity, false, true)
      assert.equal(on.error, '')
      assert.equal(off.error, '')
      assert.equal(on.acceptedSubsteps, off.acceptedSubsteps)
      assert.equal(on.audio.tick, i + n)
      on.audio.voices.forEach((v, id) => {
        assert.ok(v.every(Number.isFinite) && v[0] >= 0 && v[0] <= 1)
        if (v[0] > 0) found.add(id)
      })
      for (const k of ['x', 'v']) assert.ok(Buffer.from(a.r[k].buffer).equals(Buffer.from(b.r[k].buffer)))
    }
    assert.equal(a.c.retries, b.c.retries)
    assert.ok(b.c.retries > 0)
    for (let k = 1; k < 8; k++) assert.ok(found.has(k))
  })
