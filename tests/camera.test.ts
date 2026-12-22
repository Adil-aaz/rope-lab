import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector2, Vector3 } from 'three'
import { Rig, DragPlane, selectPoint, directions, fit, type Angle } from '../src/camera.ts'
import { bench, at } from '../src/physics/manipulation.ts'
import { Rope } from '../src/physics/model.ts'

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, a + ' vs ' + b)
const axes = Object.keys(directions) as Angle[]
function rig() {
  const g = new Rig()
  g.resize(1.5)
  g.home(new Vector3(), directions.front, 1.2)
  return g
}
function settle(g: Rig) {
  assert.ok(g.flight)
  g.update(g.flight.time + g.flight.duration + 1)
}
function screen(g: Rig, p: Vector3) {
  const v = p.clone().project(g.camera)
  return new Vector2(v.x, v.y)
}
test('C01 Default lens and perspective scale at 1 and 2 m', () => {
  const g = rig()
  assert.equal(g.camera, g.perspective)
  const width = (z: number) => screen(g, new Vector3(0.1, 0, g.camera.position.z - z)).x
  near(width(1) / width(2), 2)
  g.switchLens(false)
  near(width(1) / width(2), 1)
  near(g.span, 1.2)
})
test('C02 Orbit limits and shortest path across azimuth wrap', () => {
  const g = rig(),
    center = new Vector3(0.2, 0.4, 0.55)
  g.home(center, new Vector3(-0.01, 0, -1), 1.1)
  g.fly({ center, span: 1.1, dir: new Vector3(0.01, 0, -1).normalize() })
  const time = g.flight!.time
  for (let i = 0; i <= 40; i++) {
    g.update(time + i * 10)
    assert.ok(g.dir.z < -0.999)
    near(g.controls.target.distanceTo(center), 0)
    near(g.span, 1.1)
  }
  for (const sign of [-1, 1]) {
    g.apply({ center, dir: new Vector3(0, sign, 0), span: 1 })
    assert.ok(new Vector3(0, 1, 0).applyQuaternion(g.camera.quaternion).y > 0)
  }
})
test('C03 Repeatable views with bounded increments and no roll', () => {
  const g = rig(),
    { r } = bench('thread')
  for (const a of axes.concat(axes)) {
    g.focus(r, a)
    const time = g.flight!.time
    let prev = g.dir
    for (let i = 0; i <= 40; i++) {
      g.update(time + i * 10)
      assert.ok(prev.angleTo(g.dir) < 0.15)
      assert.ok(new Vector3(0, 1, 0).applyQuaternion(g.camera.quaternion).y > 0)
      prev = g.dir
    }
    near(g.dir.distanceTo(directions[a]), 0, 1e-7)
  }
})
test('C04 Fit includes every particle and endpoint at narrow and wide aspect', () => {
  for (const perspective of [true, false])
    for (const aspect of [0.45, 1, 1.5, 3]) {
      const g = rig()
      g.switchLens(perspective)
      g.resize(aspect)
      for (const a of axes)
        for (const mode of ['hands', 'table', 'thread'] as const) {
          const { r } = bench(mode)
          g.apply(fit(r.x, directions[a], aspect, perspective))
          for (let i = 0; i <= r.n; i++) {
            const v = new Vector3().fromArray(r.x, 3 * i).project(g.camera)
            assert.ok(Math.abs(v.x) < 0.84 && Math.abs(v.y) < 0.61 && Math.abs(v.z) < 1)
          }
        }
    }
})
test('C05 Material coordinates on a foreshortened segment, offset retained', () => {
  const r = new Rope(2)
  r.x.set([-0.34, -0.14, 0.33, 0.25, 0.17, -0.45, 0.58, 0.2, -0.5])
  for (const a of axes)
    for (const pers of [true, false]) {
      const g = rig()
      g.switchLens(pers)
      g.apply(fit(r.x, directions[a], g.aspect, pers))
      const p = new Vector3().fromArray(at(r, 0.37))
      const u = screen(g, p)
      near(selectPoint(g.camera, r, u, 720, g.aspect), 0.37, 1e-7)
      const offset = u.clone().add(new Vector2(0.008, 0.009))
      const grip = new DragPlane(g.camera, offset, p)
      near(grip.goal(g.camera, offset).distanceTo(p), 0)
    }
})
test('C05 Ray selects the visible branch at an overlap', () => {
  const g = rig(),
    r = new Rope(3)
  r.x.set([-0.2, 0, -0.1, 0.2, 0, -0.1, 0, -0.2, 0.1, 0, 0.2, 0.1])
  near(selectPoint(g.camera, r, new Vector2(), 720, 1.5), 2.5)
  g.home(new Vector3(), new Vector3(0, 0, -1), 1.2)
  near(selectPoint(g.camera, r, new Vector2(), 720, 1.5), 0.5)
})
test('C06 Plane offset and forward displacement at oblique and axial views', () => {
  for (const a of axes)
    for (const pers of [true, false]) {
      const g = rig()
      g.switchLens(pers)
      g.home(new Vector3(), directions[a], 1)
      const p = new Vector3(0.011, 0.1, 0.05)
      const grip = new DragPlane(g.camera, new Vector2(0.06, 0.12), p)
      const to = new Vector2(0.3, -0.17)
      const point = grip.goal(g.camera, to, 0.15)
      near(point.clone().sub(p).dot(grip.normal), 0.15)
      near(screen(g, point.clone().sub(grip.offset)).distanceTo(to), 0)
    }
})
test('C06 Perspective drag displacement scales with depth', () => {
  const g = rig()
  const travel = (d: number) => {
    const p = new Vector3(0, 0, g.distance - d)
    const grip = new DragPlane(g.camera, new Vector2(), p)
    return grip.goal(g.camera, new Vector2(0.3, 0)).x
  }
  near(travel(2) / travel(1), 2)
})
test('C07 Wheel zoom retains a chosen point and respects clipping', () => {
  const g = rig(),
    p = new Vector3(0.1, -0.1, 0.42),
    uv = screen(g, p)
  for (let i = 0; i < 24; i++) {
    g.zoom(uv, -250, p)
    settle(g)
    near(screen(g, p).distanceTo(uv), 0, 1e-7)
    assert.ok(Math.abs(p.clone().project(g.camera).z) < 1)
  }
})
test('C08 Camera operations preserve simulated state byte for byte', () => {
  const g = rig(),
    { r, c } = bench('thread')
  c.grab(r, 96)
  c.move([0.37, 0.21, 0.12])
  for (let i = 0; i < 300; i++) c.advance(r)
  c.release()
  const before = JSON.stringify({ r, c })
  for (const a of axes) {
    g.focus(r, a)
    settle(g)
    g.zoom(new Vector2(0.5, 0.6), -120)
    settle(g)
    g.switchLens(false)
    g.focus(r)
    settle(g)
    g.reset()
    settle(g)
  }
  assert.ok(JSON.stringify({ r, c }) === before)
})
