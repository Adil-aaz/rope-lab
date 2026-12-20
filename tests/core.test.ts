import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Rope, grids, methods, step, material } from '../src/physics/model.ts'
import { metrics } from '../src/physics/metrics.ts'
import { create } from '../src/physics/scenes.ts'
const near = (a: number, b: number, eps = 1e-10) => assert.ok(Math.abs(a - b) < eps, a + ' != ' + b)
for (const n of grids) {
  test('mass, uniform strain and constant curvature N=' + n, () => {
    const r = new Rope(n)
    near(r.m[0], material.mass / (2 * n))
    near(r.m[n], r.m[0])
    near(r.m[1], 2 * r.m[n])
    near(
      r.m.reduce((s, u) => s + u),
      material.mass,
    )
    near(metrics(create('A4', n, 'PBD')).axial, 0.5 * material.EA * material.length * 0.02 ** 2)
    for (let i = 1; i <= n; i++) {
      r.x[3 * i] = r.x[3 * i - 3] + r.l * Math.cos(i * r.l)
      r.x[3 * i + 2] = r.x[3 * i - 1] + r.l * Math.sin(i * r.l)
    }
    near(metrics(r).bending, 0.5 * material.EI * (n - 1) * r.l)
    near(metrics(r).axial, 0)
  })
}
for (const method of methods) {
  test(method + ' release, gravity, 3D bend and determinism', () => {
    const a = create('A4', 96, method),
      end = a.x.at(-3)!
    step(a)
    assert.ok(a.x.at(-3)! < end)
    near(a.x[0], 0)
    const b = new Rope(96, method)
    b.gravity = 9.81
    step(b)
    near(b.x[1], -9.81 * b.h ** 2)
    const c = create('sag', 96, method),
      d = create('sag', 96, method)
    for (let i = 0; i < 100; i++) {
      step(c)
      step(d)
    }
    assert.deepEqual(c.x, d.x)
    assert.ok(metrics(c).bending > 0)
    assert.ok(c.x[146] !== create('sag', 96, method).x[146])
    const e = new Rope(8, method)
    e.x[14] = 0.001
    const before = metrics(e).bending
    step(e)
    assert.ok(metrics(e).bending < before)
  })
}
