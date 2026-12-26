import { Pairs, Closest } from './pairs.ts'
import { Bending } from './vectorBend.ts'
import { step, passes, type Rope } from './model.ts'
import { metrics } from './metrics.ts'

export class Pair extends Closest {
  i = 0
  j = 0
  W = 0
  lambda = 0
  friction = 0
  slip = false
  localWork = 0
  tx = 0
  ty = 0
  tz = 0
  // A previous normal is only a trial separating axis. Project BOTH
  // current segments again. Their convex hulls are disjoint by more than
  // the diameter if the projected intervals are. Fall back near equality.
  separated(x: Float64Array, a: number, b: number, d: number) {
    const { nx, ny, nz } = this
    const X = x[a] - x[b],
      Y = x[a + 1] - x[b + 1],
      Z = x[a + 2] - x[b + 2]
    const u = x[a + 3] - x[a],
      v = x[a + 4] - x[a + 1],
      w = x[a + 5] - x[a + 2]
    const p = x[b + 3] - x[b],
      q = x[b + 4] - x[b + 1],
      r = x[b + 5] - x[b + 2]
    const gap =
      X * nx +
      Y * ny +
      Z * nz +
      Math.min(0, u * nx + v * ny + w * nz) -
      Math.max(0, p * nx + q * ny + r * nz)
    if (gap <= d) return false
    const scale =
      1 +
      Math.abs(X) +
      Math.abs(Y) +
      Math.abs(Z) +
      Math.abs(u) +
      Math.abs(v) +
      Math.abs(w) +
      Math.abs(p) +
      Math.abs(q) +
      Math.abs(r)
    return gap > d + 1e-12 * scale && nx * nx + ny * ny + nz * nz <= 1 + 1e-14
  }
  // Remove the entire previous row at its old material coordinates.
  // The new unilateral projection can reduce (or release) its reaction.
  undo(r: Rope) {
    this.apply(
      r,
      -this.nx * this.lambda - this.tx,
      -this.ny * this.lambda - this.ty,
      -this.nz * this.lambda - this.tz,
    )
  }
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
    const p = r.x, w = r.w, a = 3 * i, b = 3 * j
    const l0 = w[i] * (1 - s), l1 = w[i + 1] * s
    const r0 = w[j] * (t - 1), r1 = w[j + 1] * -t
    p[a] += l0 * x
    p[a + 1] += l0 * y
    p[a + 2] += l0 * z
    p[a + 3] += l1 * x
    p[a + 4] += l1 * y
    p[a + 5] += l1 * z
    p[b] += r0 * x
    p[b + 1] += r0 * y
    p[b + 2] += r0 * z
    p[b + 3] += r1 * x
    p[b + 4] += r1 * y
    p[b + 5] += r1 * z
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
        w = k === 0 ? 1 - s : k === 1 ? s : k === 2 ? t - 1 : -t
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
    this.localWork = (-f * (d - W * f)) / (r.h * r.h)
    this.slip ||= !stick
    if (!f) return
    const x = (-a * f) / d,
      y = (-b * f) / d,
      z = (-e * f) / d
    this.tx = x
    this.ty = y
    this.tz = z
    this.apply(r, x, y, z)
    this.friction += f
    // Exact change of the quadratic kinetic term for this impulse at
    // the current iterate. Later elastic projections have separate work.
    const work = (x * a + y * b + z * e + 0.5 * W * (x * x + y * y + z * z)) / (r.h * r.h)
    c.positive = Math.max(c.positive, work)
    c.D -= work
  }
}
export interface Rejection {
  ticks: number
  k: number
  substep: number
  retry: number
  reason: string
  travel: number
  travelLimit: number
  depth: number
  selfDepth: number
  depthLimit: number
  excess: number
  peakExcess: number
  limit: number
  active: number
  found: number
}

export class SelfContact {
  rejections: Rejection[] = []
  refinements = 0
  refinedUntil = 0
  measuredSelf = 0
  minLength = Infinity
  slideLoss = 0
  slipDistance = 0
  private spareRows: Pair[] = []
  private spareActive: Pair[] = []
  private previous: Float64Array[]
  private fraction = 1
  private candidates: number[] = []
  // A per-query membership table, never a cache of positions or contacts.
  // Use a sparse fallback for large research meshes.
  private readonly seen: Uint8Array | Set<number>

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
  get candidateCount() {
    return this.candidates.length
  }
  constructor(r: Rope) {
    this.seen = r.n <= 512 ? new Uint8Array(r.n * r.n) : new Set<number>()
    this.tree = new Pairs(r.n, r.l, r.mat.diameter)
    this.solver = new Bending(r.n)
    this.previous = [r.old, r.stretch, r.bend, r.axis].map((a) => a.slice())
    this.history = r.x.slice()
    this.vel = r.v.slice()
  }
  bending(r: Rope, p: number) {
    this.solver.solve(r, p)
  }
  beforeProjection?(_r: Rope, p: number): void
  afterProjection?(_r: Rope, p: number): void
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
  // Only material indices survive a sweep. Spatial data is measured again
  // against the current iterate. Rebind after every row swap and new query.
  private append(key: number, n: number) {
    const k = this.candidates.length
    const f = this.rows[k] ?? (this.rows[k] = new Pair())
    f.i = Math.floor(key / n)
    f.j = key % n
    f.lambda = 0
    this.candidates.push(key)
  }
  project(r: Rope, p: number) {
    this.beforeProjection?.(r, p)
    const D = this.D,
      positive = this.positive
    // Retain row indices across iterations even when the BVH order changes.
    if (p === passes - 1 && this.count) {
      const seen = this.seen
      const found = this.find(r, 0.0005)
      if (seen instanceof Uint8Array) {
        seen.fill(0)
        for (const key of this.candidates) seen[key] = 1
        for (const key of found) if (!seen[key]) this.append(key, r.n)
      } else {
        seen.clear()
        for (const key of this.candidates) seen.add(key)
        for (const key of found) if (!seen.has(key)) this.append(key, r.n)
      }
    }
    this.sweep(r, p)
    this.afterProjection?.(r, p)
    if (p === passes - 1 && this.count) {
      for (let sweep = 0; sweep < 16; sweep++) {
        let worst = 0
        for (let k = 0; k < this.candidates.length; k++) {
          const row = this.rows[k], i = row.i, j = row.j
          if (!row.lambda && row.separated(r.x, 3 * i, 3 * j, r.mat.diameter)) continue
          const gap = r.mat.diameter - this.tmp.measure(r.x, i, j)
          if (gap > worst) worst = Math.max(worst, gap - this.allowance(r, i, j))
          // This scan only decides whether to perform another full sweep.
          // The final depth audit still visits every candidate.
          if (worst >= 1e-8) break
        }
        if (worst < 1e-8) break
        this.D = D
        this.positive = positive
        this.refinements++
        this.sweep(r, p)
        this.afterProjection?.(r, p)
      }
    }
    if (p !== passes - 1) {
      this.D = D
      this.positive = positive
    }
  }
  // Bound recovery acceleration, i.e. correction proportional to dt².
  // removing the same old error at h/k would create velocity proportional
  // to k. The guard still measures the full, unmodified geometric depth.
  allowance(r: Rope, i: number, j: number) {
    if (this.fraction === 1) return 0
    return (1 - this.fraction) * Math.max(0, r.mat.diameter - this.tmp.measure(r.old, i, j))
  }
  sweep(r: Rope, p: number) {
    const { rows, active, profile, timing } = this,
      d = r.mat.diameter
    this.load = this.traction = this.interior = this.sliding = this.stuck = 0
    active.length = 0
    const keys = this.candidates
    if (!p) {
      keys.length = 0
      for (const key of this.find(r, 0.0005)) this.append(key, r.n)
    }
    // Time scans in groups between reactions. A clock read per rejected
    // candidate can cost more than the distance calculation itself.
    let t = profile ? performance.now() : 0
    for (let k = 0; k < keys.length; k++) {
      const f = rows[k], i = f.i, j = f.j
      if (p && !f.lambda && f.separated(r.x, 3 * i, 3 * j, d)) continue
      // Linearise at the coupled iterate before removing this row. Measuring
      // the normal in the unconstrained state can change nearest features
      // under heavy load and make repeated sweeps oscillate.
      let gap: number
      if (p && f.lambda) {
        const q = this.tmp
        q.measure(r.x, i, j)
        f.undo(r)
        f.s = q.s
        f.t = q.t
        f.nx = q.nx
        f.ny = q.ny
        f.nz = q.nz
        f.d = q.d
        let projected = 0
        for (let axis = 0; axis < 3; axis++) {
          const a = 3 * i + axis,
            b = 3 * j + axis
          projected +=
            (axis === 0 ? q.nx : axis === 1 ? q.ny : q.nz) *
            ((1 - q.s) * r.x[a] + q.s * r.x[a + 3] - (1 - q.t) * r.x[b] - q.t * r.x[b + 3])
        }
        gap = d - projected
      } else gap = d - f.measure(r.x, i, j)
      f.lambda = f.friction = f.tx = f.ty = f.tz = 0
      f.slip = false
      f.localWork = 0
      if (gap <= 1e-14) continue
      const depth = gap - this.allowance(r, i, j)
      if (depth <= 1e-14) continue
      if (profile) {
        timing.narrow += performance.now() - t
        t = performance.now()
      }
      active.push(f)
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
    this.measuredSelf = d
    return d
  }
  finish(r: Rope) {
    this.hits += this.count
    for (const f of this.active) {
      // Tangential force times the slip left by the final local solve.
      // Keep the impulse's separate kinetic diagnostic D for ROPE-02C.
      this.slideLoss -= f.localWork
      this.positive = Math.max(this.positive, f.localWork)
      this.load += f.lambda / r.h ** 2
      this.normalImpulse += f.lambda / r.h
      this.traction += f.friction / r.h ** 2
      if (f.slip || !this.staticMu) {
        if (f.slip) this.sliding++
        let x = 0,
          y = 0,
          z = 0
        for (let k = 0; k < 4; k++) {
          const index = 3 * (k < 2 ? f.i + k : f.j + k - 2),
            a = k === 0 ? 1 - f.s : k === 1 ? f.s : k === 2 ? f.t - 1 : -f.t
          x += a * (r.x[index] - r.old[index])
          y += a * (r.x[index + 1] - r.old[index + 1])
          z += a * (r.x[index + 2] - r.old[index + 2])
        }
        const dot = f.nx * x + f.ny * y + f.nz * z
        this.slipDistance += Math.sqrt(Math.max(0, x * x + y * y + z * z - dot * dot))
      } else if (this.staticMu) this.stuck++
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
      !Number.isFinite(this.staticMu) ||
      !(this.staticMu >= this.kineticMu && this.kineticMu >= 0)
    )
      throw Error('Invalid self contact setup')
    const { x, v, h, mat, ticks, time, lost } = r,
      d = mat.diameter
    let speed2 = 0
    for (let j = 0; j < v.length; j += 3)
      speed2 = Math.max(speed2, v[j] ** 2 + v[j + 1] ** 2 + v[j + 2] ** 2)
    // Retain half steps briefly after a recovered retry. All safety tests still apply.
    const startK = Math.max(
      this.refinedUntil > r.ticks ? 2 : 1,
      Math.ceil((Math.sqrt(speed2) * h) / (0.24 * d)),
    )
    if (startK > 128) throw Error('No safe step: travel requires ' + startK + ' substeps (limit 128)')
    const oldScale = this.scale
    const initial = metrics(r)
    const scale =
      this.scale ||
      Math.max(1e-6, initial.axial + initial.bending + initial.kinetic + Math.abs(initial.potential))
    const limit = 0.0005 * scale,
      travelLimit = 0.25 * d,
      depthLimit = 0.025 * d
    const state = [
      this.D,
      this.positive,
      this.load,
      this.traction,
      this.stuck,
      this.sliding,
      this.interior,
      this.hits,
      this.normalImpulse,
      this.minLength,
      this.slipDistance,
      this.slideLoss,
      this.measuredSelf,
    ]
    this.history.set(x)
    this.vel.set(v)
    const buffers = [r.old, r.stretch, r.bend, r.axis]
    buffers.forEach((a, i) => this.previous[i].set(a))
    const swap = () => {
      ;[this.rows, this.spareRows] = [this.spareRows, this.rows]
      ;[this.active, this.spareActive] = [this.spareActive, this.active]
    }
    let retry = 0
    for (let k = startK; k <= 128; k *= 2) {
      this.beginAttempt?.()
      swap()
      this.hits = this.normalImpulse = 0
      this.fraction = 1 / (k * k)
      let travel = 0,
        depth = 0,
        selfDepth = 0,
        peakExcess = -Infinity,
        excess = 0,
        substep = 0,
        reason = ''
      try {
        if (!ticks) {
          r.old.set(x)
          if (this.depth(r) > depthLimit) throw Error('Repair initial overlap first')
        }
        r.h = h / k
        for (let m = 0; m < k; m++) {
          substep = m + 1
          step(r, this)
          this.finish(r)
          let max2 = 0,
            min2 = Infinity
          for (let j = 0; j < x.length; j += 3) {
            max2 = Math.max(
              max2,
              (x[j] - r.old[j]) ** 2 + (x[j + 1] - r.old[j + 1]) ** 2 + (x[j + 2] - r.old[j + 2]) ** 2,
            )
            if (j)
              min2 = Math.min(
                min2,
                (x[j] - x[j - 3]) ** 2 + (x[j + 1] - x[j - 2]) ** 2 + (x[j + 2] - x[j - 1]) ** 2,
              )
          }
          this.minLength = Math.min(this.minLength, Math.sqrt(min2))
          travel = Math.max(travel, Math.sqrt(max2))
          depth = Math.max(depth, this.depth(r))
          selfDepth = Math.max(selfDepth, this.measuredSelf)
          let work = this.externalWork?.() ?? 0
          for (let j = 0; j < x.length; j++) work += r.force[j] * (x[j] - this.history[j])
          excess = metrics(r).total - initial.total - work
          peakExcess = Math.max(peakExcess, excess)
          if (!(this.minLength > 1e-12)) reason = 'collapsed edge'
          else if (!(travel <= travelLimit)) reason = 'travel'
          else if (!(depth <= depthLimit)) reason = selfDepth > depthLimit ? 'self depth' : 'surface depth'
          else if (!Number.isFinite(excess)) reason = 'nonfinite energy'
          if (reason) break
        }
        if (!reason && excess > limit) {
          reason = 'energy'
          this.energyRetries++
        }
      } catch (error) {
        reason = String(error)
      }
      if (!reason) {
        this.scale = scale
        this.maxExcess = Math.max(this.maxExcess, excess)
        this.lastDepth = depth
        this.maxDepth = Math.max(this.maxDepth, depth)
        this.maxTravel = Math.max(this.maxTravel, travel)
        this.bound = Math.min(this.bound, Math.sqrt((0.975 * d) ** 2 - travel ** 2))
        if (retry && mat.refineTicks) this.refinedUntil = ticks + 1 + mat.refineTicks
        this.substeps = k
        if (k > 1) for (let i = 0; i < r.n; i++) r.stretch[i] *= k * k
        r.h = h
        r.ticks = ticks + 1
        r.time = r.ticks * h
        return
      }
      const entry = {
        ticks,
        k,
        substep,
        retry: ++retry,
        reason,
        travel,
        travelLimit,
        depth,
        selfDepth,
        depthLimit,
        excess,
        peakExcess,
        limit,
        active: this.count,
        found: this.candidates.length,
      }
      this.rejections.push(entry)
      this.retries++
      this.rollback?.()
      swap()
      ;[
        this.D,
        this.positive,
        this.load,
        this.traction,
        this.stuck,
        this.sliding,
        this.interior,
        this.hits,
        this.normalImpulse,
        this.minLength,
        this.slipDistance,
        this.slideLoss,
        this.measuredSelf,
      ] = state
      x.set(this.history)
      v.set(this.vel)
      buffers.forEach((a, i) => a.set(this.previous[i]))
      r.lost = lost
      r.h = h
      r.ticks = ticks
      r.time = time
      this.scale = oldScale
      if (!substep) throw Error(reason)
    }
    const e = this.rejections.at(-1)!
    const detail =
      e.reason === 'energy'
        ? 'ΔE−W ' + e.excess.toExponential(3) + ' > ' + limit.toExponential(3) + ' Дж'
        : e.reason === 'travel'
          ? 'ход ' + (e.travel * 1000).toFixed(4) + ' > ' + travelLimit * 1000 + ' мм'
          : e.reason.includes('depth')
            ? e.reason + ' ' + (e.depth * 1000).toFixed(4) + ' > ' + depthLimit * 1000 + ' мм'
            : e.reason
    throw Error('No safe self-contact step · t=' + time.toFixed(6) + ' · k=' + e.k + ' · ' + detail)
  }
}
