import { sample } from './materials.ts'
import { Rope, material, type Material } from './model.ts'
import { samples, isSample, initialize } from './bundle.ts'
import { SelfContact } from './self.ts'
import { Contact } from './contact.ts'
import { floor, box } from './experiments.ts'
import { sceneC } from './selfScenes.ts'

export type XYZ = [number, number, number]
export const benches = ['dual', 'bollard', 'hands', 'thread', 'table', ...samples] as const
export const peg = { kind: 'cylinder', radius: 0.072, half: 0.22 } as const
export const twoHands = (id: string) => id === 'dual' || id === 'bollard'
export type Bench = (typeof benches)[number]
export function at(r: Rope, u: number, x = r.x): XYZ {
  const i = Math.min(Math.floor(u), r.n - 1),
    t = u - i,
    j = 3 * i
  return [0, 1, 2].map((k) => x[j + k] * (1 - t) + t * x[j + 3 + k]) as XYZ
}
export function dist(a: XYZ, b: XYZ) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

// One isotropic compliant link at a fixed material coordinate. The input
// target is a command, never a particle position or prescribed velocity.
export type Side = 'Left' | 'Right'
export const sides = ['Left', 'Right'] as const
export class Grip {
  hand: Side
  segment: number
  t: number
  stiffness = 170
  damping = 1.25
  limit = 2.2
  velocity: XYZ = [0, 0, 0]
  previous: { target: XYZ; lambda: XYZ; force: number; work: number; velocity: XYZ } | null = null
  force = 0
  work = 0
  state: 'Grabbing' | 'Holding' = 'Grabbing'

  u: number
  goal: XYZ
  target: XYZ
  lambda: XYZ = [0, 0, 0]
  constructor(r: Rope, u: number, hand: Side = 'Left') {
    this.stiffness = r.mat.gripK ?? this.stiffness
    this.hand = hand
    this.segment = Math.min(Math.floor(u), r.n - 1)
    this.t = u - this.segment
    this.u = u
    this.goal = at(r, u)
    this.target = [...this.goal]
  }
  slew(h: number) {
    this.previous = {
      target: [...this.target],
      lambda: [...this.lambda],
      velocity: [...this.velocity],
      force: this.force,
      work: this.work,
    }
    const f = Math.min(1, h * 45, (1.25 * h) / Math.max(1e-12, dist(this.goal, this.target)))
    for (let k = 0; k < 3; k++) {
      const dx = f * (this.goal[k] - this.target[k])
      this.velocity[k] = dx / h
      this.target[k] += dx
    }
  }
  project(r: Rope, pass: number) {
    const { u, lambda: L, target } = this,
      { x, old, w, h } = r
    if (!pass) L.fill(0)
    const i = Math.min(Math.floor(u), r.n - 1),
      t = u - i,
      s = 1 - t,
      W = w[i] * s * s + w[i + 1] * t * t
    const K = this.stiffness * h * h,
      C = this.damping * h
    const next: XYZ = [0, 0, 0]
    let sq = 0
    for (let k = 0; k < 3; k++) {
      const j = 3 * i + k,
        p = s * x[j] + t * x[j + 3],
        p0 = s * old[j] + t * old[j + 3]
      next[k] = L[k] + (K * (target[k] - p) - C * (p - p0) - L[k]) / (1 + W * (K + C))
      sq += next[k] ** 2
    }
    const scale = sq ? Math.min(1, (this.limit * h * h) / Math.sqrt(sq)) : 1
    for (let k = 0; k < 3; k++) {
      const j = 3 * i + k,
        delta = next[k] * scale - L[k]
      L[k] = next[k] * scale
      x[j] += s * w[i] * delta
      x[j + 3] += t * w[i + 1] * delta
    }
  }
}

export class Manipulation extends SelfContact {
  support: Contact
  mode: Bench
  grip: Grip | null = null
  right: Grip | null = null
  generation = { Left: 0, Right: 0 }
  workByHand = { Left: 0, Right: 0 }
  stepWork = { Left: 0, Right: 0 }
  getGrip(hand: Side) {
    return hand === 'Left' ? this.grip : this.right
  }
  force = 0
  work = 0
  totalWork = 0
  selfDepth = 0
  solidDepth = 0
  peakStrain = 0
  peakSpeed = 0
  simultaneous = 0
  fixture: number[] = []
  private saved: number[] = []
  #spare: Contact
  cylinder?: Contact
  #backup?: Contact
  private pegD = 0
  private pegPositive = 0
  constructor(r: Rope, mode: Bench) {
    super(r)
    this.mode = mode
    if (mode === 'bollard') {
      this.cylinder = new Contact(r.n, peg)
      this.#backup = new Contact(r.n, peg)
    }
    this.#spare = new Contact(r.n, mode === 'table' ? box : floor)
    this.support = new Contact(r.n, mode === 'table' ? box : floor)
  }
  release(hand: Side = 'Left') {
    if (hand === 'Right') this.right = null
    else this.grip = null
    this.force = Math.max(this.grip?.force ?? 0, this.right?.force ?? 0)
  }
  grab(r: Rope, u: number, hand: Side = 'Left') {
    if (!(u >= 0 && u <= r.n) || (!r.w[u] && Number.isInteger(u))) return false
    const other = hand === 'Left' ? this.right : this.grip
    if (other && Math.abs(other.u - u) * r.l < r.mat.diameter * 0.5) return false
    this.generation[hand]++
    const g = new Grip(r, u, hand)
    if (hand === 'Left') this.grip = g
    else this.right = g
    return true
  }
  move(p: XYZ, hand: Side = 'Left') {
    const g = this.getGrip(hand)
    if (!g || p.length !== 3 || !p.every((v) => Number.isFinite(v) && Math.abs(v) < 1e6)) return
    g.goal = [...p]
  }
  anchor(r: Rope, i: number, fixed: boolean) {
    if (i !== 0 && i !== r.n) throw Error('End anchors only')
    if (this.grip?.u === i) this.release()
    if (this.right?.u === i) this.release('Right')
    r.pin(i, fixed)
    this.solver.last = null
  }
  private swapConstraints() {
    const s = this.support,
      b = this.#spare
    ;[s.rows, b.rows] = [b.rows, s.rows]
    ;[s.active, b.active] = [b.active, s.active]
    ;[s.budgets, b.budgets] = [b.budgets, s.budgets]
    ;[s.tangents, b.tangents] = [b.tangents, s.tangents]
  }
  beginAttempt() {
    if (this.cylinder) {
      const next = this.#backup!
      next.D = this.cylinder.D
      next.positive = this.cylinder.positive
      this.#backup = this.cylinder
      this.cylinder = next
    }
    const s = this.support
    this.saved = [
      s.D,
      s.positive,
      s.load,
      s.traction,
      s.count,
      s.stuck,
      s.sliding,
      s.interior,
      this.selfDepth,
      this.solidDepth,
      this.peakStrain,
      this.peakSpeed,
      this.simultaneous,
      this.force,
      this.work,
      ...(this.grip?.lambda ?? [0, 0, 0]),
      ...(this.right?.lambda ?? [0, 0, 0]),
      this.grip?.force ?? 0,
      this.right?.force ?? 0,
      this.stepWork.Left,
      this.stepWork.Right,
    ]
    this.swapConstraints()
    this.work = this.stepWork.Left = this.stepWork.Right = 0
  }
  rollback() {
    if (this.cylinder) [this.cylinder, this.#backup] = [this.#backup!, this.cylinder]
    const s = this.support
    this.swapConstraints()
    ;[
      s.D,
      s.positive,
      s.load,
      s.traction,
      s.count,
      s.stuck,
      s.sliding,
      s.interior,
      this.selfDepth,
      this.solidDepth,
      this.peakStrain,
      this.peakSpeed,
      this.simultaneous,
      this.force,
      this.work,
    ] = this.saved
    if (this.grip) {
      this.grip.lambda = this.saved.slice(15, 18) as XYZ
      this.grip.force = this.saved[21]
    }
    if (this.right) {
      this.right.lambda = this.saved.slice(18, 21) as XYZ
      this.right.force = this.saved[22]
    }
    for (const g of [this.grip, this.right]) if (g?.previous) g.work = g.previous.work
    this.stepWork.Left = this.saved.at(-2)!
    this.stepWork.Right = this.saved.at(-1)!
  }
  externalWork() {
    return this.work
  }
  floorEnabled = true
  private surfaceD = 0
  private surfacePositive = 0
  beforeProjection(r: Rope, p: number) {
    // Keep the solve invariant under a change of hand labels.
    const a = this.grip,
      b = this.right
    if (a && b && b.u < a.u) {
      b.project(r, p)
      a.project(r, p)
    } else {
      a?.project(r, p)
      b?.project(r, p)
    }
    if (this.cylinder) {
      this.pegD = this.cylinder.D
      this.pegPositive = this.cylinder.positive
    }
    this.surfaceD = this.support.D
    this.surfacePositive = this.support.positive
  }
  afterProjection(r: Rope, p: number) {
    const post = this.cylinder
    if (post) {
      post.D = this.pegD
      post.positive = this.pegPositive
      post.staticMu = this.support.staticMu
      post.kineticMu = this.support.kineticMu
      post.traction = post.load = post.stuck = post.sliding = post.interior = 0
      post.project(r, p)
    }
    const s = this.support
    if (!this.floorEnabled && s.surface.kind === 'floor') {
      if (!p) s.clear()
      return
    }
    s.D = this.surfaceD
    s.positive = this.surfacePositive
    s.traction = s.load = s.stuck = s.sliding = s.interior = 0
    s.project(r, p)
  }
  finish(r: Rope) {
    super.finish(r)
    this.force = 0
    for (const hand of sides) {
      const g = this.getGrip(hand)
      if (!g) continue
      const p = at(r, g.u),
        old = at(r, g.u, r.old)
      g.force = Math.hypot(...g.lambda) / r.h ** 2
      this.force = Math.max(this.force, g.force)
      for (let k = 0; k < 3; k++) this.stepWork[hand] += (g.lambda[k] * (p[k] - old[k])) / r.h ** 2
      // The attempt's running total includes each accepted subdivision once.
      g.work = (g.previous?.work ?? 0) + this.stepWork[hand]
      g.state = 'Holding'
    }
    this.work = this.stepWork.Left + this.stepWork.Right
    if ((this.grip || this.right) && this.load > 0 && this.support.load > 0) this.simultaneous++
    const { x, v, l } = r
    for (let j = 0; j < x.length; j += 3) {
      this.peakSpeed = Math.max(this.peakSpeed, Math.sqrt(v[j] ** 2 + v[j + 1] ** 2 + v[j + 2] ** 2))
      if (j + 3 < x.length)
        this.peakStrain = Math.max(
          this.peakStrain,
          Math.abs(
            Math.sqrt((x[j + 3] - x[j]) ** 2 + (x[j + 4] - x[j + 1]) ** 2 + (x[j + 5] - x[j + 2]) ** 2) /
              l -
              1,
          ),
        )
    }
  }
  depth(r: Rope) {
    const a = super.depth(r),
      s = this.support
    let b =
      !this.floorEnabled && s.surface.kind === 'floor'
        ? 0
        : Math.max(0, r.mat.diameter / 2 - s.queries.minimum(s.surface, r.x))
    if (this.cylinder) b = Math.max(b, r.mat.diameter / 2 - this.cylinder.queries.minimum(peg, r.x))
    this.solidDepth = Math.max(this.solidDepth, b)
    this.selfDepth = Math.max(this.selfDepth, a)
    return Math.max(a, b)
  }
  advance(r: Rope) {
    const s = this.support
    if (!(s.staticMu >= s.kineticMu && s.kineticMu >= 0 && Number.isFinite(s.staticMu)))
      throw Error('Invalid surface friction')
    const held = [this.grip, this.right].filter((g): g is Grip => !!g)
    const prior = held.map(({ previous, state }) => ({ previous, state }))
    for (const g of held) g.slew(r.h)
    try {
      super.advance(r)
    } catch (error) {
      held.forEach((g, i) => Object.assign(g, g.previous, prior[i]))
      throw error
    }
    held.forEach((g) => {
      this.workByHand[g.hand] += this.stepWork[g.hand]
    })
    this.totalWork += this.work
  }
}

// A vertical eye on visible laboratory clips. Parameter s is the rest
// coordinate from end A. The long outgoing arm turns smoothly onto the floor.
function eye(s: number): XYZ {
  const R = 0.105,
    h = 0.12,
    arc = 0.75 * Math.PI * R,
    m = 0.135 + R + arc
  const d = s - m,
    a = Math.min(Math.abs(d) / R, 0.75 * Math.PI),
    q = Math.max(0, Math.abs(d) - arc)
  let x = Math.sign(d) * (R * Math.sin(a) + q * Math.cos(a)),
    y = h + Math.SQRT2 * R + R * Math.cos(a) - q * Math.sin(a)
  const z = 0.006 * Math.sin((a * 2) / 3) * Math.sign(d)
  // The exit is on the left. Mirror the whole scene so B is on the right.
  const radius = 0.075,
    L = (h - 0.006 - radius * (1 - Math.SQRT1_2)) * Math.SQRT2
  if (d > arc + R + L) {
    const excess = d - arc - R - L,
      theta = Math.min(excess / radius, Math.PI / 4)
    x =
      -L * Math.SQRT1_2 -
      radius * (Math.SQRT1_2 - Math.sin(Math.PI / 4 - theta)) -
      Math.max(0, excess - (radius * Math.PI) / 4)
    y = 0.006 + radius * (1 - Math.cos(Math.PI / 4 - theta))
  }
  return [-x, y, z]
}
export function bench(mode: Bench, n = 96, mat: Material = twoHands(mode) ? sample('Flexible') : material) {
  const r = new Rope(n, 'XPBD-block', mat),
    c = new Manipulation(r, mode)
  r.gravity = 9.81
  r.drag = 2
  if (twoHands(mode)) {
    for (let i = 0; i <= n; i++)
      r.x.set([(i - n / 2) * r.l, mat.diameter / 2, mode === 'bollard' ? 0.155 : 0], 3 * i)
  } else if (isSample(mode)) initialize(r, mode)
  else if (mode === 'thread') {
    for (let i = 0; i <= n; i++) r.x.set(eye(i * r.l), i * 3)
    c.fixture = [6, 25, 40, 59].map((k) => (k * n) / 96)
    for (const i of c.fixture) r.pin(i)
  } else if (mode === 'table') {
    const sample = sceneC('cross', n).r
    for (let i = 0; i <= n; i++) {
      const j = 3 * i
      r.x.set([sample.x[j], 0.152 + sample.x[j + 2], sample.x[j + 1]], j)
    }
  } else {
    for (let i = 0; i <= n; i++) {
      const a = (i * r.l - 0.72) / 0.85
      r.x.set([0.85 * Math.sin(a), 0.006, 0.85 * (1 - Math.cos(a)) - 0.12], 3 * i)
    }
  }
  return { r, c }
}
