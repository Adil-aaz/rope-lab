import { test } from 'node:test'
import assert from 'node:assert/strict'
import { at, bench, peg } from '../src/physics/manipulation.ts'
import { Session, checkpoint, controls } from '../src/physics/session.ts'
import { braid } from '../src/game/braid.ts'
import { Vector3 } from 'three'

for (const [steps, sides] of [
  [3, 12],
  [6, 20],
  [9, 32],
])
  test('V03/V04 radius, shared rings, stationary UVs ' + sides, () => {
    const { r } = bench('dual')
    const tube = braid(r.n, steps, sides),
      { position, normal, uv } = tube.geo.attributes
    const uvBefore = uv.array.slice(),
      axis = new Vector3(),
      p = new Vector3()
    const stride = sides + 1
    assert.equal(tube.geo.index.count, (96 * steps + 1) * sides * 6)
    tube.update(r.x, 0.006)
    for (let j = 0; j <= 96; j++) {
      const t = (j / 96) * 5
      r.x.set([0.288 * Math.sin(t), 0.006 + 0.288 * (1 - Math.cos(t)), 0.12 * Math.sin(0.25 * t)], j * 3)
    }
    tube.update(r.x, 0.006)
    assert.deepEqual(uv.array, uvBefore)
    for (let row = 0; row <= 96 * steps; row++) {
      const i = row * stride
      axis.fromArray(at(r, row / steps))
      for (const attr of [position, normal]) {
        for (const k of ['getX', 'getY', 'getZ']) assert.equal(attr[k](i), attr[k](i + sides))
      }
      for (let j = i; j < i + stride; j++) {
        const rad = p.fromBufferAttribute(position, j).distanceTo(axis)
        assert.ok(rad >= 0.00559 && rad <= 0.0060001)
      }
    }
    const last = position.array.slice()
    tube.update(r.x, 0.006)
    for (let i = 0; i < last.length; i++) assert.ok(Math.abs(last[i] - position.array[i]) < 1e-7)
  })
test('A02 post contact resists a pull, survives checkpoint and stays outside the cylinder', () => {
  const { r, c } = bench('bollard')
  assert.deepEqual(at(r, 48), [0, 0.006, 0.155])
  assert.ok(c.grab(r, 48))
  c.move([0, 0.04, -0.2])
  let touch = 0
  for (let i = 0; i < 620; i++) {
    c.advance(r)
    touch += Number(c.cylinder.load > 0)
    assert.ok(c.cylinder.queries.minimum(peg, r.x) >= 0.0057)
  }
  assert.ok(touch > 10)
  const q = new Session(checkpoint(r, c, 1))
  for (let i = 0; i < 32; i++) {
    c.advance(r)
    q.c.advance(q.r)
  }
  assert.deepEqual(q.r.x, r.x)
  assert.deepEqual(q.r.v, r.v)
  assert.equal(c.cylinder.D, q.c.cylinder.D)
})
test('V06 omitting plots does not change physics, retries or work', () => {
  const { r, c } = bench('dual')
  c.grab(r, 24)
  c.grab(r, 74, 'Right')
  c.move([-0.25, 0.12, 0.09])
  const k = checkpoint(r, c, 1),
    input = controls(r, c, null, 1)
  const a = new Session(k).run(input, 300),
    b = new Session(k).run(input, 300, Infinity, false)
  assert.equal(b.error, '')
  assert.ok(a.samples.length > 0)
  assert.equal(b.samples.length, 0)
  for (const prop of ['rope', 'contact', 'rejections', 'acceptedSubsteps'])
    assert.deepEqual(a[prop], b[prop])
})
