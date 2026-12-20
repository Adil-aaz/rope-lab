import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suite } from '../tools/checks02b.ts'
import { Queries } from '../src/physics/geometry.ts'
import { floor, line, post, box } from '../src/physics/experiments.ts'
import { Contact } from '../src/physics/contact.ts'
import { dt } from '../src/physics/model.ts'

// Share a run, keep each threshold and its result visible in node --test.
let data: ReturnType<typeof suite>
for (const id of ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09'] as const) {
  test(id, () => {
    data ??= suite()
    assert.ok(data.pass[id], id + ' failed. See npm run study:02b')
  })
}
test('edge minimum between clear endpoints, exact radial and diagonal distances', () => {
  const q = new Queries(1)
  const a = new Float64Array([-0.0075, 0, 0.1859, 0.0075, 0, 0.1859])
  const d = q.minimum(post, a)
  assert.ok(Math.abs(d - 0.0059) < 1e-12 && q.nodes.every((p) => p.d > 0.006))
  assert.ok(Math.abs(q.inside.t - 0.5) < 1e-12)
  const b = new Float64Array([0.27, 0.144, 0.273, 0.274, 0.14, 0.273])
  assert.ok(Math.abs(q.minimum(box, b) - Math.sqrt(17) * 0.001) < 1e-10)
})
test('Coulomb impulse points against slip and stays within the cone', () => {
  const { r, c } = line(96, floor, 0.006)
  for (let i = 2; i < r.v.length; i += 3) r.v[i] = 0.4
  c.advance(r)
  for (let i = 2; i < r.x.length; i += 3) {
    assert.ok(c.tangents[i] < 0)
    assert.ok(Math.abs(c.tangents[i] + 0.3 * c.budgets[i - 1]) < 1e-15)
  }
  assert.ok(Math.abs(c.traction - 0.3 * 0.981) < 1e-10)
  assert.ok(Math.abs(c.D - c.traction * r.v[2] * dt) < 1e-12)
})
test('invalid contact requests do not start a time step', () => {
  assert.throws(() => new Contact(96, floor, 0.2, 0.4))
  const { r, c } = line(96, floor, 0)
  assert.throws(() => c.advance(r), /Initial overlap/)
  assert.equal(r.ticks, 0)
})
