import test from 'node:test'
import assert from 'node:assert/strict'
import { create, advance } from '../src/physics/scenes.ts'
import { metrics } from '../src/physics/metrics.ts'
import { grids, material, step } from '../src/physics/model.ts'
import { MidpointRelease } from '../src/physics/midpoint.ts'

// Independent checks of the proposed baseline. Study of rejected methods
// and their measured errors is recorded separately by npm run study.
const agrees = (x: number, y: number, tol: number) => assert.ok(Math.abs(x / y - 1) <= tol, x + ' vs ' + y)
for (const n of grids) {
  test('A1 equilibrium and weight, N=' + n, () => {
    const r = create('A1', n, 'XPBD-block')
    while (r.time < 3) advance(r, 'A1')
    const mu = material.mass / material.length
    agrees(-r.x[n * 3 + 1] - material.length, (mu * 9.81 * material.length ** 2) / (2 * material.EA), 0.05)
    agrees(metrics(r).left + r.m[0] * 9.81, material.mass * 9.81, 0.05)
  })
  test('A2 reaction and doubling EA, N=' + n, () => {
    for (const EA of [100, 200]) {
      const r = create('A2', n, 'XPBD-block', { ...material, EA })
      for (let i = 1; i <= n; i++) r.x[3 * i] *= 1.02
      step(r)
      const q = metrics(r)
      agrees(q.left, EA * 0.02, 0.05)
      agrees(q.right, q.left, 0.03)
      assert.ok(q.residual! < 0.002)
    }
  })
  test('A3 small deflection and doubling EI, N=' + n, () => {
    for (const EI of [0.0001, 0.0002]) {
      const r = create('A3', n, 'XPBD-block', { ...material, EI })
      while (r.time < 4) step(r)
      const b = material.length / 8
      agrees(-r.x[3 * n + 1], (0.00025 * b ** 3) / (3 * EI), 0.1)
      assert.ok(metrics(r).bending > 0)
    }
  })
  test('A4 conservative midpoint release, N=' + n, () => {
    const r = create('A4', n, 'XPBD-block'),
      m = new MidpointRelease(r)
    const q = metrics(r)
    let peakK = 0
    while (r.time < 3) {
      m.advance(r)
      const a = metrics(r)
      agrees(a.total, q.total, 0.05)
      peakK = Math.max(a.kinetic, peakK)
    }
    assert.ok(peakK > q.total * 0.9)
  })
}
