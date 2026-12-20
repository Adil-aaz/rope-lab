import { Pairs, Closest } from './pairs.ts'
import { Bending } from './vectorBend.ts'
import { step, type Rope } from './model.ts'
import { metrics } from './metrics.ts'

export class Pair extends Closest {
  i = 0
  j = 0
  W = 0
  lambda = 0
  friction = 0
  slip = false
  prepare(r: Rope, i: number, j: number) {
    this.i = i
    this.j = j
    const { s, t } = this,
      w = r.w
    this.W = w[i] * (1 - s) ** 2 + w[i + 1] * s * s + w[j] * (1 - t) ** 2 + w[j + 1] * t * t
    if (!this.W) throw Error('Immovable overlap')
  }
  apply(r: Rope, x: number, y: number, z: number) {
    const { s, t, i, j } = this
    for (let k = 0; k < 4; k++) {
      const a = k < 2 ? i + k : j + k - 2,
        b = r.w[a] * [1 - s, s, t - 1, -t][k]
      r.x[3 * a] += b * x
      r.x[3 * a + 1] += b * y
      r.x[3 * a + 2] += b * z
    }
  }
  normal(r: Rope, i: number, j: number, depth: number) {
    this.prepare(r, i, j)
    const dl = depth / this.W
    this.apply(r, this.nx * dl, this.ny * dl, this.nz * dl)
    this.lambda += dl
    return dl
  }
  // Relative displacement at the same two material coordinates.
  tangent(r: Rope, dl: number, c: SelfContact) {
    const { i, j, s, t, nx, ny, nz, W } = this
    let a = 0,
      b = 0,
      e = 0
    for (let k = 0; k < 4; k++) {
      const p = 3 * (k < 2 ? i + k : j + k - 2),
        w = [1 - s, s, t - 1, -t][k]
      a += w * (r.x[p] - r.old[p])
      b += w * (r.x[p + 1] - r.old[p + 1])
      e += w * (r.x[p + 2] - r.old[p + 2])
    }
    const dot = a * nx + b * ny + e * nz
    a -= dot * nx
    b -= dot * ny
    e -= dot * nz
    const d = Math.sqrt(a * a + b * b + e * e),
      stick = d <= W * c.staticMu * dl
    const f = stick ? d / W : c.kineticMu * dl
    this.slip ||= !stick
    if (!f) return
    const x = (-a * f) / d,
      y = (-b * f) / d,
      z = (-e * f) / d
    this.apply(r, x, y, z)
    this.friction += f
    // Exact change of the quadratic kinetic term for this impulse at
    // the current iterate. Later elastic projections have separate work.
    const work = (x * a + y * b + z * e + 0.5 * W * (x * x + y * y + z * z)) / (r.h * r.h)
    c.positive = Math.max(c.positive, work)
    c.D -= work
  }
}
export class SelfContact {
  tree: Pairs
  solver: Bending
  rows: Pair[] = []
  active: Pair[] = []
  tmp = new Closest()
  staticMu = 0.4
  kineticMu = 0.3
  D = 0
  positive = 0
  load = 0
  traction = 0
  stuck = 0
  sliding = 0
  interior = 0
  hits = 0
  normalImpulse = 0
  maxDepth = 0
  lastDepth = 0
  maxTravel = 0
  substeps = 0
  retries = 0
  bound = Infinity
  maxExcess = 0
  scale = 0
  energyRetries = 0
  history: Float64Array
  vel: Float64Array
  profile = false
  timing = { broad: 0, narrow: 0, normal: 0, friction: 0 }
  get count() {
    return this.active.length
  }
  constructor(r: Rope) {
    this.tree = new Pairs(r.n, r.l, r.mat.diameter)
    this.solver = new Bending(r.n)
    this.history = r.x.slice()
    this.vel = r.v.slice()
  }
  bending(r: Rope, p: number) {
    this.solver.solve(r, p)
  }
  // Initial overlap is a configuration error. Project separately from time
  // integration, with bounded local moves and no synthetic velocities.
  repair(r: Rope) {
    if (r.ticks) throw Error('Initial states only')
    const start = r.x.slice(),
      d = r.mat.diameter,
      f = new Closest()
    for (let pass = 0; pass < 128; pass++) {
      let depth = 0,
        a = 0,
        b = 0
      for (const key of this.tree.find(r.x, r.x, d)) {
        const i = Math.floor(key / r.n),
          j = key % r.n,
          g = d - f.measure(r.x, i, j)
        if (g > depth) {
          depth = g
          a = i
          b = j
        }
      }
      if (depth <= 1e-10) return
      // Smooth the deepest defect over a compact support to avoid imposing
      // a grid-scale kink. This is only for invalid input before t=0.
      f.measure(r.x, a, b)
      const bump = (u: number) => (Math.abs(u) < 6 * d ? 0.5 * (1 + Math.cos((Math.PI * u) / (6 * d))) : 0)
      for (let i = 0; i <= r.n; i++)
        if (r.w[i]) {
          const h = 0.5 * Math.min(d / 12, depth) * (bump((i - a - f.s) * r.l) - bump((i - b - f.t) * r.l))
          r.x[3 * i] += h * f.nx
          r.x[3 * i + 1] += h * f.ny
          r.x[3 * i + 2] += h * f.nz
        }
    }
    r.x.set(start)
    throw Error('Unresolved initial crossing')
  }
  find(r: Rope, pad: number) {
    const t = this.profile ? performance.now() : 0
    const keys = this.tree.find(r.old, r.x, r.mat.diameter + pad)
    if (this.profile) this.timing.broad += performance.now() - t
    return keys
  }
  project(r: Rope, p: number) {
    const { tree, rows, active, profile, timing } = this,
      d = r.mat.diameter
    if (!p) {
      this.load = this.traction = this.interior = this.sliding = this.stuck = 0
      active.length = 0
      this.find(r, 0.0005)
    }
    const keys = tree.keys
    // Time scans in groups between reactions. A clock read per rejected
    // candidate can cost more than the distance calculation itself.
    let t = profile ? performance.now() : 0
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k],
        i = Math.floor(key / r.n),
        j = key % r.n
      const f = rows[k] ?? (rows[k] = new Pair())
      if (!p) {
        f.lambda = f.friction = 0
        f.slip = false
      }
      const depth = d - f.measure(r.x, i, j)
      if (depth <= 1e-14) continue
      if (profile) {
        timing.narrow += performance.now() - t
        t = performance.now()
      }
      if (!f.lambda) active.push(f)
      const dl = f.normal(r, i, j, depth)
      if (profile) {
        timing.normal += performance.now() - t
        t = performance.now()
      }
      if (this.staticMu) f.tangent(r, dl, this)
      if (profile) {
        timing.friction += performance.now() - t
        t = performance.now()
      }
    }
    if (profile) timing.narrow += performance.now() - t
  }
  // Independent refit after all four projections catches new pairs,
  // including those moved in by constraints. A failed bound rejects the path.
  depth(r: Rope) {
    const keys = this.find(r, 1e-12),
      t = this.profile ? performance.now() : 0
    let d = 0
    for (const k of keys)
      d = Math.max(d, r.mat.diameter - this.tmp.measure(r.x, Math.floor(k / r.n), k % r.n))
    if (this.profile) this.timing.narrow += performance.now() - t
    return d
  }
  finish(r: Rope) {
    this.hits += this.count
    for (const f of this.active) {
      this.load += f.lambda / r.h ** 2
      this.normalImpulse += f.lambda / r.h
      this.traction += f.friction / r.h ** 2
      if (f.slip) this.sliding++
      else if (this.staticMu) this.stuck++
      if (f.s > 0 && f.s < 1 && f.t > 0 && f.t < 1) this.interior++
    }
  }
  // Optional coupled constraints share the same rollback boundary.
  beginAttempt?(): void
  externalWork?(): number
  rollback?(): void
  advance(r: Rope) {
    if (
      r.method !== 'XPBD-block' ||
      r.n !== this.tree.n ||
      r.root ||
      r.clamp ||
      !(this.staticMu >= this.kineticMu && this.kineticMu >= 0)
    )
      throw Error('Invalid self contact setup')
    const { x, v, h, mat, ticks, time, lost } = r,
      d = mat.diameter
    const { D, positive } = this
    this.history.set(x)
    this.vel.set(v)
    if (!ticks) {
      r.old.set(x)
      if (this.depth(r) > d * 0.025) throw Error('Repair initial overlap first')
    }
    const initial = metrics(r)
    if (!this.scale)
      this.scale = Math.max(
        1e-6,
        initial.axial + initial.bending + initial.kinetic + Math.abs(initial.potential),
      )
    let speed = 0
    for (let j = 0; j < x.length; j += 3) speed = Math.max(speed, v[j] ** 2 + v[j + 1] ** 2 + v[j + 2] ** 2)
    for (let k = Math.max(1, Math.ceil((Math.sqrt(speed) * h) / (0.24 * d))); k <= 128; k *= 2) {
      this.hits = this.normalImpulse = 0
      this.beginAttempt?.()
      let travel = 0,
        depth = 0,
        good = true
      r.h = h / k
      for (let m = 0; m < k; m++) {
        step(r, this)
        this.finish(r)
        let max2 = 0
        for (let j = 0; j < x.length; j += 3)
          max2 = Math.max(
            max2,
            (x[j] - r.old[j]) ** 2 + (x[j + 1] - r.old[j + 1]) ** 2 + (x[j + 2] - r.old[j + 2]) ** 2,
          )
        travel = Math.max(travel, Math.sqrt(max2))
        depth = Math.max(depth, this.depth(r))
        if (!(travel <= 0.25 * d && depth <= 0.025 * d)) {
          good = false
          break
        }
      }
      if (good) {
        let work = this.externalWork?.() ?? 0
        for (let j = 0; j < x.length; j++) work += r.force[j] * (x[j] - this.history[j])
        const extra = metrics(r).total - initial.total - work
        if (extra > 0.0005 * this.scale) {
          good = false
          this.energyRetries++
        } else this.maxExcess = Math.max(this.maxExcess, extra)
      }
      if (good) {
        this.lastDepth = depth
        this.maxDepth = Math.max(this.maxDepth, depth)
        this.maxTravel = Math.max(this.maxTravel, travel)
        this.bound = Math.min(this.bound, Math.sqrt((0.975 * d) ** 2 - travel ** 2))
        this.substeps = k
        if (k > 1) for (let i = 0; i < r.n; i++) r.stretch[i] *= k * k
        r.h = h
        r.ticks = ticks + 1
        r.time = r.ticks * h
        return
      }
      this.retries++
      this.rollback?.()
      x.set(this.history)
      v.set(this.vel)
      r.lost = lost
      r.h = h
      r.ticks = ticks
      r.time = time
      this.D = D
      this.positive = positive
    }
    throw Error('No safe self-contact step at t=' + time)
  }
}
