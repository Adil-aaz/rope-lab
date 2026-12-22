import {
  Box3,
  type Mesh,
  MathUtils,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Spherical,
  Vector2,
  Vector3,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Rope } from './physics/model.ts'

export type Lens = PerspectiveCamera | OrthographicCamera
export type Angle = 'three' | 'top' | 'front' | 'side'
export const directions = {
  three: new Vector3(0.68, 0.78, 1).normalize(),
  top: new Vector3(0, 1, 0.00001).normalize(),
  front: new Vector3(0, 0, 1),
  side: new Vector3(1, 0, 0),
}
const tan = Math.tan(Math.PI / 8),
  minSpan = 0.055,
  maxSpan = 32
type Pose = { center: Vector3; dir: Vector3; span: number }
type Flight = { from: Pose; to: Pose; time: number; duration: number }
export function fit(x: Float64Array, dir: Vector3, aspect: number, perspective: boolean): Pose {
  const box = new Box3().setFromArray(x),
    center = box.getCenter(new Vector3())
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), dir).normalize()
  const up = new Vector3().crossVectors(dir, right)
  const v = new Vector3()
  let span = 0.12
  for (let i = 0; i < x.length; i += 3) {
    v.fromArray(x, i).sub(center)
    const depth = perspective ? tan * (v.dot(dir) + 0.018) : 0
    const lateral = (Math.abs(v.dot(right)) + 0.018) / (0.83 * aspect)
    const vertical = (Math.abs(v.dot(up)) + 0.018) / 0.6
    span = Math.max(span, 2 * (depth + Math.max(lateral, vertical)))
  }
  return { center, dir: dir.clone(), span }
}

export class Rig {
  perspective = new PerspectiveCamera(45, 1, 0.001, 60)
  ortho = new OrthographicCamera(-1, 1, 1, -1, 0.001, 60)
  camera: Lens = this.perspective
  controls: OrbitControls<Lens>
  aspect = 1
  workshop = false
  flight: Flight | null = null
  initial: Pose = { center: new Vector3(), dir: directions.three, span: 1 }
  constructor(canvas?: HTMLCanvasElement) {
    this.camera.position.set(0, 0, 2)
    const c = (this.controls = new OrbitControls<Lens>(this.camera, canvas ?? null))
    c.minPolarAngle = 0.00001
    c.maxPolarAngle = Math.PI - 0.00001
    c.minDistance = minSpan / (2 * tan)
    c.maxDistance = 80
    c.minZoom = 1 / maxSpan
    c.maxZoom = 1 / minSpan
    c.rotateSpeed = 0.56
    c.zoomSpeed = 0.82
    c.screenSpacePanning = true
    c.addEventListener('start', () => this.cancel())
  }
  cancel() {
    this.flight = null
  }
  get distance() {
    return this.camera.position.distanceTo(this.controls.target)
  }
  get span() {
    return this.camera === this.perspective ? this.distance * 2 * tan : 1 / this.ortho.zoom
  }
  get dir() {
    return this.camera.position.clone().sub(this.controls.target).normalize()
  }
  get pose(): Pose {
    return { center: this.controls.target.clone(), dir: this.dir, span: this.span }
  }
  resize(aspect: number) {
    const previous = this.aspect
    this.aspect = aspect
    this.perspective.aspect = aspect
    this.ortho.left = -aspect / 2
    this.ortho.right = aspect / 2
    this.ortho.top = 0.5
    this.ortho.bottom = -0.5
    this.perspective.updateProjectionMatrix()
    this.ortho.updateProjectionMatrix()
    const ratio = Math.max(1, 1.5 / aspect) / Math.max(1, 1.5 / previous)
    this.initial.span *= ratio
    if (ratio !== 1) {
      const p = this.pose
      p.span *= ratio
      this.apply(p)
      this.cancel()
    }
  }
  apply(p: Pose) {
    const span = MathUtils.clamp(p.span, minSpan, maxSpan)
    if (this.workshop) this.limit(p.center)
    this.controls.target.copy(p.center)
    const d =
      this.camera === this.perspective
        ? span / (2 * tan)
        : this.workshop
          ? Math.max(0.36, span * 0.79)
          : Math.max(4, span)
    this.camera.position.copy(p.center).addScaledVector(p.dir, d)
    if (this.camera === this.ortho) {
      this.ortho.zoom = 1 / (this.workshop ? Math.min(2.15, span) : span)
      this.ortho.updateProjectionMatrix()
    }
    this.controls.update()
    this.camera.updateMatrixWorld()
  }
  home(center: Vector3, dir: Vector3, height: number) {
    this.initial = {
      center: center.clone(),
      dir: dir.clone().normalize(),
      span: height * Math.max(1, 1.5 / this.aspect),
    }
    this.cancel()
    this.apply(this.initial)
  }
  switchLens(perspective: boolean) {
    const lens = perspective ? this.perspective : this.ortho
    if (this.camera === lens) return
    const p = this.pose
    this.cancel()
    this.controls.object = this.camera = lens
    this.apply(p)
  }
  fly(to: Pose, duration = 400) {
    this.flight = { from: this.pose, to, time: performance.now(), duration }
  }
  focus(r: Rope, angle?: Angle) {
    if (angle === 'three') this.switchLens(true)
    this.fly(fit(r.x, angle ? directions[angle] : this.dir, this.aspect, this.camera === this.perspective))
  }
  local(center: Vector3) {
    this.fly({ center, dir: this.dir, span: Math.min(0.25, this.span * 0.55) }, 330)
  }
  reset() {
    this.switchLens(true)
    this.fly(this.initial)
  }
  // Wheel zoom around the screen position at the pivot depth, keeping
  // the same world-space point under the cursor in both projections.
  zoom(ndc: Vector2, delta: number, hit?: Vector3) {
    const p = this.pose,
      base = this.flight?.duration === 140 ? this.flight.to.span : p.span
    let span = MathUtils.clamp(
      base * Math.exp(MathUtils.clamp(delta * 0.00125, -0.55, 0.55)),
      minSpan,
      maxSpan,
    )
    const v = new Vector3(ndc.x * this.aspect, ndc.y, 0).applyQuaternion(this.camera.quaternion)
    if (hit && this.camera === this.perspective) {
      const depth = this.camera.position.clone().sub(hit).dot(p.dir)
      if (depth > 0 && span < p.span) span = Math.max(span, p.span * Math.min(1, 0.04 / depth))
      p.center.lerp(hit, 1 - span / p.span)
    } else p.center.addScaledVector(v, (p.span - span) * 0.5)
    this.fly({ ...p, span }, 140)
  }
  private limit(t: Vector3) {
    t.x = MathUtils.clamp(t.x, -1.04, 1.04)
    t.y = MathUtils.clamp(t.y, 0.012, 0.94)
    t.z = MathUtils.clamp(t.z, -0.58, 0.58)
  }
  update(now = performance.now()) {
    const f = this.flight
    if (!f) {
      if (this.workshop) {
        const t = this.controls.target,
          v = this.camera.position
        v.sub(t)
        this.limit(t)
        v.add(t)
      }
      this.controls.update()
      this.camera.updateMatrixWorld()
      return
    }
    const t = MathUtils.clamp((now - f.time) / f.duration, 0, 1),
      k = t * t * (3 - 2 * t)
    const a = new Spherical().setFromVector3(f.from.dir),
      b = new Spherical().setFromVector3(f.to.dir)
    const delta = b.theta - a.theta
    a.theta += k * Math.atan2(Math.sin(delta), Math.cos(delta))
    a.phi = MathUtils.lerp(a.phi, b.phi, k)
    const span =
      f.duration === 140
        ? MathUtils.lerp(f.from.span, f.to.span, k)
        : f.from.span * (f.to.span / f.from.span) ** k
    this.apply({
      center: f.from.center.clone().lerp(f.to.center, k),
      dir: new Vector3().setFromSpherical(a),
      span,
    })
    if (t >= 1) this.cancel()
  }
}

export function ray(camera: Lens, ndc: Vector2) {
  camera.updateMatrixWorld()
  const caster = new Raycaster()
  caster.setFromCamera(ndc, camera)
  return caster.ray
}

export class DragPlane {
  normal: Vector3
  start: Vector3
  offset: Vector3
  depth = 0
  lower: number
  constructor(camera: Lens, ndc: Vector2, start: Vector3) {
    this.normal = camera.getWorldDirection(new Vector3())
    this.start = start.clone()
    this.lower = Math.max(-1.5, camera.near + 0.012 - this.normal.dot(start.clone().sub(camera.position)))
    this.offset = start.clone().sub(this.intersection(camera, ndc))
  }
  intersection(camera: Lens, ndc: Vector2) {
    const p = this.start.clone().addScaledVector(this.normal, this.depth)
    const plane = new Plane().setFromNormalAndCoplanarPoint(this.normal, p)
    return ray(camera, ndc).intersectPlane(plane, new Vector3()) ?? p
  }
  goal(camera: Lens, ndc: Vector2, step = 0) {
    this.depth = MathUtils.clamp(this.depth + step, this.lower, 1.5)
    return this.intersection(camera, ndc).add(this.offset)
  }
}

// Search in world space. A screen-interpolation parameter is not a
// material coordinate under perspective foreshortening.
export function selectPoint(
  camera: Lens,
  r: Rope,
  ndc: Vector2,
  height: number,
  aspect: number,
  ends = true,
  obstacle?: Box3 | Mesh,
) {
  const beam = ray(camera, ndc),
    forward = camera.getWorldDirection(new Vector3())
  const a = new Vector3(),
    b = new Vector3(),
    p = new Vector3(),
    v = new Vector3()
  const solid =
    obstacle && !(obstacle instanceof Box3)
      ? (new Raycaster(beam.origin, beam.direction).intersectObject(obstacle, false)[0]?.distance ??
        Infinity)
      : obstacle && beam.intersectBox(obstacle, v)
        ? v.distanceTo(beam.origin)
        : Infinity
  const rad = r.mat.diameter / 2
  let best = -1,
    score = Infinity
  const depth = (pos: Vector3) => v.copy(pos).sub(camera.position).dot(forward)
  const screenDistance = (pos: Vector3) => {
    v.copy(pos).project(camera)
    return (Math.hypot((v.x - ndc.x) * aspect, v.y - ndc.y) * height) / 2
  }
  if (ends)
    for (const i of [0, r.n]) {
      p.fromArray(r.x, 3 * i)
      const d = depth(p)
      if (
        d < camera.near ||
        d > camera.far ||
        (obstacle && !(obstacle instanceof Box3) && p.distanceTo(beam.origin) > solid + rad)
      )
        continue
      const pixels = screenDistance(p)
      if (pixels <= 16 && pixels < score) {
        score = pixels
        best = i
      }
    }
  if (best >= 0) return r.w[best] ? best : -1
  for (let i = 0; i < r.n; i++) {
    a.fromArray(r.x, i * 3)
    b.fromArray(r.x, 3 * i + 3)
    const gap = Math.sqrt(beam.distanceSqToSegment(a, b, undefined, p))
    const z = depth(p)
    if (z < camera.near || z > camera.far || p.distanceTo(beam.origin) > solid + rad) continue
    const scale = camera instanceof PerspectiveCamera ? (2 * tan * z) / height : 1 / (camera.zoom * height)
    if (gap > Math.max(10 * scale, rad + 4 * scale)) continue
    const cost =
      gap <= rad
        ? (p.distanceTo(beam.origin) - Math.sqrt(rad * rad - gap * gap)) / (camera.far + 1)
        : 1 + screenDistance(p)
    if (cost >= score) continue
    const length = a.distanceToSquared(b)
    if (!length) continue
    const t = MathUtils.clamp(v.copy(p).sub(a).dot(b.sub(a)) / length, 0, 1)
    if (ends && ((!r.w[i] && t < 1e-6) || (!r.w[i + 1] && t > 1 - 1e-6))) continue
    best = i + t
    score = cost
  }
  return best
}
