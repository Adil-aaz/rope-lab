import { MathUtils, Plane, Vector2, Vector3 } from 'three'
import { ray, type Lens } from '../camera.ts'
import { at, type XYZ } from '../physics/manipulation.ts'
import type { Rope } from '../physics/model.ts'

export type Scheme = 'hybrid' | 'rings' | 'classic'
export const keepGrip = (mode: Scheme, existing: boolean, moved: boolean, latched: boolean) =>
  existing || !moved || mode === 'rings' || latched

export function liftDelta(dy: number, mode: number, fine: boolean, gain: number) {
  return -dy * (mode === 1 ? 1 / 3 : mode === 2 ? 1 : 1 / 100) * 0.006 * gain * (fine ? 0.2 : 1)
}

export function heightMM(y: number, diameter: number) {
  return Math.round(Math.max(0, y - diameter / 2) * 1000)
}

// Hold a horizontal plane fixed throughout the gesture. Wheel changes only Y,
// even with a perspective camera. Never steer the rope by orbiting the camera.
export class TableDrag {
  plane: Plane
  offset = new Vector3()
  goal: Vector3
  constructor(camera: Lens, cursor: Vector2, initial: XYZ) {
    this.goal = new Vector3(...initial)
    this.plane = new Plane(new Vector3(0, 1, 0), -initial[1])
    const hit = ray(camera, cursor).intersectPlane(this.plane, new Vector3())
    if (hit) this.offset.copy(this.goal).sub(hit)
  }
  move(camera: Lens, cursor: Vector2) {
    const hit = ray(camera, cursor).intersectPlane(this.plane, new Vector3())
    if (hit) {
      this.goal.x = hit.x + this.offset.x
      this.goal.z = hit.z + this.offset.z
    }
  }
}

export function clearance(r: Rope, u: number) {
  const p = at(r, u), d = r.mat.diameter
  let nearest = 3 * d, peer: XYZ | null = null
  for (let i = 0; i < r.n; i++) {
    if (Math.abs(i + 0.5 - u) * r.l < d * 3.5) continue
    const j = 3 * i, x = r.x[j], z = r.x[j + 2]
    const vx = r.x[j + 3] - x, vz = r.x[j + 5] - z
    const f = MathUtils.clamp(((p[0] - x) * vx + (p[2] - z) * vz) / (vx * vx + vz * vz || 1), 0, 1)
    const gap = Math.hypot(x + f * vx - p[0], z + f * vz - p[2])
    if (gap >= nearest) continue
    nearest = gap
    peer = at(r, i + f)
  }
  if (!peer) return null
  return { peer, above: p[1] > peer[1], separation: nearest,
    margin: Math.round((Math.abs(p[1] - peer[1]) - d) * 1000) }
}

// Distinct runs under the pointer, ordered by camera depth. Used only when
// the player explicitly asks for layers, never to grab through the table.
export function layersAt(camera: Lens, r: Rope, ndc: Vector2) {
  const beam = ray(camera, ndc), a = new Vector3(), b = new Vector3(), pt = new Vector3()
  const hits: { u: number; distance: number; depth: number }[] = []
  let prev = -2
  for (let i = 0; i < r.n; i++) {
    a.fromArray(r.x, 3 * i)
    b.fromArray(r.x, 3 * (i + 1))
    const distance = Math.sqrt(beam.distanceSqToSegment(a, b, undefined, pt))
    if (distance > r.mat.diameter * 0.75) continue
    const depth = pt.distanceTo(beam.origin)
    const u = i + MathUtils.clamp(pt.distanceTo(a) / (b.distanceTo(a) || 1), 0, 1)
    if (i !== prev + 1) hits.push({u,distance,depth})
    else if (distance < hits.at(-1)!.distance) hits[hits.length-1] = {u,distance,depth}
    prev = i
  }
  return hits.sort((a,b) => a.depth - b.depth)
}
