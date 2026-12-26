import { Hit, Queries, edge, point, type Surface } from './geometry.ts'
import { passes, step, type Rope } from './model.ts'
import { metrics } from './metrics.ts'
import { Bending } from './vectorBend.ts'

export class Support extends Hit {
  lambda = 0
  first = 0
  index = 0
}
// Each projected normal correction supplies a nonnegative Coulomb budget.
// A vertex is registered once. Interior edge contacts have their own rows.
export class Contact {
  floorEnabled = true
  surface: Surface
  staticMu: number
  kineticMu: number
  queries: Queries
  rows: Support[]
  load = 0
  traction = 0
  count = 0
  stuck = 0
  sliding = 0
  interior = 0
  active: Support[] = []
  D = 0
  positive = 0
  maxDepth = 0
  maxTravel = 0
  substeps = 0
  retries = 0
  budgets: Float64Array
  tangents: Float64Array
  solver: Bending
  bending(r: Rope, pass: number) {
    this.solver.solve(r, pass)
  }
  lastDepth = 0
  minGap = Infinity
  hits = 0
  normalImpulse = 0
  energyRetries = 0
  minSteps = 1
  successiveRefinements = 0
  rejectedPeak = 0
  energyScale = 0
  maxExcess = 0
  history: Float64Array
  vel: Float64Array
  constructor(n: number, surface: Surface, staticMu = 0.4, kineticMu = 0.3) {
    if (!(staticMu >= kineticMu && kineticMu >= 0)) throw Error('Require mu_s >= mu_k >= 0')
    this.surface = surface
    this.staticMu = staticMu
    this.kineticMu = kineticMu
    this.queries = new Queries(n)
    this.solver = new Bending(n)
    this.rows = Array.from({ length: 2 * n + 1 }, (_, i) => {
      const row = new Support()
      row.index = i
      return row
    })
    this.history = new Float64Array(3 * (n + 1))
    this.vel = this.history.slice()
    this.budgets = this.history.slice()
    this.tangents = this.history.slice()
  }
  push(r: Rope, i: number, f: Hit, row: Support, depth: number) {
    const { x, w } = r,
      j = i * 3,
      t = f.t,
      u = 1 - t,
      W = w[i] * u * u + (t ? w[i + 1] * t * t : 0)
    if (W === 0) throw Error('Fixed support penetrates obstacle')
    const dl = depth / W,
      a = w[i] * u * dl
    const B = this.budgets
    B[j] += u * dl * f.x
    B[j + 1] += u * dl * f.y
    B[j + 2] += u * dl * f.z
    x[j] += a * f.x
    x[j + 1] += a * f.y
    x[j + 2] += a * f.z
    if (t) {
      const b = w[i + 1] * t * dl
      B[j + 3] += t * dl * f.x
      B[j + 4] += t * dl * f.y
      B[j + 5] += t * dl * f.z
      x[j + 3] += b * f.x
      x[j + 4] += b * f.y
      x[j + 5] += b * f.z
    }
    if (!row.lambda) this.active.push(row)
    row.lambda += dl
    row.copy(f)
    row.first = i
  }
  clear() {
    this.budgets.fill(0)
    this.tangents.fill(0)
    for (const f of this.active) f.lambda = 0
    this.active.length = 0
    this.traction = this.load = this.count = this.stuck = this.sliding = this.interior = 0
  }
  project(r: Rope, pass: number) {
    const { x, n, mat } = r,
      s = this.surface,
      rad = mat.diameter * 0.5
    if (!pass) this.clear()
    if (!this.floorEnabled && s.kind === 'floor') return
    if (s.kind === 'floor' && !s.Q) return this.plane(r, rad, pass === passes - 1)
    const { nodes, inside } = this.queries
    for (let i = 0; i <= n; i++) {
      const j = i * 3,
        a = nodes[i]
      point(s, x[j], x[j + 1], x[j + 2], a)
      if (a.d < rad - 1e-14) this.push(r, i, a, this.rows[i], rad - a.d)
    }
    if (s.kind !== 'floor') {
      for (let i = 0; i < n; i++) {
        edge(s, x, 3 * i, nodes[i], nodes[i + 1], inside)
        if (inside.t > 1e-7 && inside.t < 1 - 1e-7 && inside.d < rad - 1e-14)
          this.push(r, i, inside, this.rows[n + 1 + i], rad - inside.d)
      }
    }
    this.friction(r, pass === passes - 1)
  }
  // Each horizontal support has one scalar multiplier, no shared endpoints.
  // Remove its previous correction before reprojecting, including unloading.
  plane(r: Rope, rad: number, final: boolean) {
    const { x, w, n } = r,
      { budgets: B, rows, active } = this
    let count = 0
    for (let i = 0, j = 1; i <= n; i++, j += 3) {
      if (B[j]) {
        x[j] -= w[i] * B[j]
        B[j] = rows[i].lambda = 0
      }
      if (x[j] >= rad - 1e-14) continue
      if (!w[i]) throw Error('Fixed support penetrates obstacle')
      const f = rows[i]
      f.set(x[j], 0, 1, 0)
      f.first = i
      B[j] = f.lambda = (rad - x[j]) / w[i]
      x[j] += w[i] * B[j]
      active[count++] = f
    }
    active.length = count
    this.friction(r, final, true)
  }
  friction(r: Rope, final: boolean, plane = false) {
    const { x, old, w, h } = r
    const { budgets: B, tangents: T, staticMu, kineticMu } = this
    let positive = this.positive, loss = this.D, traction = this.traction
    let stuck = this.stuck, sliding = this.sliding
    if (final) {
      this.count = this.active.length
      for (const f of this.active) {
        this.load += f.lambda / (h * h)
        if (f.t) this.interior++
      }
    }
    if (this.staticMu === 0) return
    for (let i = 0; i <= r.n; i++) {
      const j = 3 * i
      if (!B[j + 1] && (plane || (!B[j] && !B[j + 2])) && !T[j] && !T[j + 1] && !T[j + 2]) continue
      const W = w[i], bx = B[j], by = B[j + 1], bz = B[j + 2]
      const L = Math.sqrt(bx ** 2 + by ** 2 + bz ** 2)
      if (!L || !W) {
        if (T[j] || T[j + 1] || T[j + 2])
          for (let k = j; k < j + 3; k++) {
            x[k] -= W * T[k]
            T[k] = 0
          }
        continue
      }
      const X = x[j] - old[j] - W * T[j],
        Y = x[j + 1] - old[j + 1] - W * T[j + 1],
        Z = x[j + 2] - old[j + 2] - W * T[j + 2]
      const d = (X * bx + Y * by + Z * bz) / (L * L)
      const tx = X - d * bx,
        ty = Y - d * by,
        tz = Z - d * bz
      const slip = Math.sqrt(tx * tx + ty * ty + tz * tz)
      const required = slip / W
      const stick = required <= staticMu * L
      const impulse = stick ? required : kineticMu * L
      const scale = slip > 0 ? -impulse / slip : 0
      T[j] = scale * tx
      T[j + 1] = scale * ty
      T[j + 2] = scale * tz
      x[j] = old[j] + X + W * T[j]
      x[j + 1] = old[j + 1] + Y + W * T[j + 1]
      x[j + 2] = old[j + 2] + Z + W * T[j + 2]
      if (final) {
        const work =
          (T[j] * (x[j] - old[j]) +
            T[j + 1] * (x[j + 1] - old[j + 1]) +
            T[j + 2] * (x[j + 2] - old[j + 2])) /
          (h * h)
        positive = Math.max(positive, work)
        // An exact stick has no tangential displacement. Retain its
        // unrounded work above for the independent sign check.
        if (!stick) loss -= work
        traction += impulse / (h * h)
        if (stick) stuck++
        else sliding++
      }
    }
    if (final) {
      this.positive = positive
      this.D = loss
      this.traction = traction
      this.stuck = stuck
      this.sliding = sliding
    }
  }
  // Split the nominal step rather than clipping velocities. Accept only
  // paths with endpoint motion <= r/2 and a bounded capsule clearance.
  advance(r: Rope) {
    if (r.method !== 'XPBD-block' || r.clamp || this.queries.nodes.length !== r.n + 1)
      throw Error('Expected XPBD-block with matching free hinges')
    const { x, v, h, mat, ticks, time, lost } = r,
      rad = mat.diameter / 2
    const disabled = !this.floorEnabled && this.surface.kind === 'floor'
    if (!disabled && !ticks && this.queries.minimum(this.surface, x) < 0.95 * rad)
      throw Error('Initial overlap outside contact tolerance')
    this.history.set(x)
    this.vel.set(v)
    const D = this.D,
      positive = this.positive
    const start = metrics(r)
    if (!this.energyScale)
      this.energyScale = Math.max(
        1e-6,
        start.kinetic + start.axial + start.bending + Math.abs(start.potential),
      )
    let speed = 0
    for (let j = 0; j < x.length; j += 3) speed = Math.max(speed, v[j] ** 2 + v[j + 1] ** 2 + v[j + 2] ** 2)
    const oldRetries = this.energyRetries
    let k = Math.max(this.minSteps, Math.ceil((Math.sqrt(speed) * h) / (0.49 * rad)))
    this.lastDepth = 0
    for (; k <= 128; k *= 2) {
      let good = true,
        depth = 0,
        travel = 0
      this.hits = 0
      this.normalImpulse = 0
      r.h = h / k
      for (let m = 0; m < k; m++) {
        step(r, this)
        this.hits += this.count
        this.normalImpulse += this.load * r.h
        let d = 0
        for (let j = 0; j < x.length; j += 3)
          d = Math.max(
            d,
            (x[j] - r.old[j]) ** 2 + (x[j + 1] - r.old[j + 1]) ** 2 + (x[j + 2] - r.old[j + 2]) ** 2,
          )
        travel = Math.max(travel, Math.sqrt(d))
        const gap = disabled ? Infinity : this.queries.minimum(this.surface, x) - rad
        depth = Math.max(depth, -gap)
        this.minGap = gap
        if (!(travel <= 0.5 * rad && depth <= 0.05 * rad)) {
          good = false
          break
        }
      }
      if (good) {
        // Re-integrate suspicious energy gains, without rescaling positions,
        // velocities, friction or energy. Forces are constant per outer step.
        let work = 0
        for (let j = 0; j < x.length; j++) work += r.force[j] * (x[j] - this.history[j])
        const excess = metrics(r).total - start.total - work
        if (excess > 0.0005 * this.energyScale) {
          good = false
          this.energyRetries++
          this.rejectedPeak = Math.max(this.rejectedPeak, excess)
        } else this.maxExcess = Math.max(this.maxExcess, excess)
      }
      if (good) {
        this.lastDepth = depth
        this.maxDepth = Math.max(this.maxDepth, depth)
        this.maxTravel = Math.max(this.maxTravel, travel)
        r.ticks = ticks + 1
        // If consecutive attempts always need refinement, reuse the smaller
        // step until reset, instead of repeatedly paying for rejected solves.
        this.successiveRefinements = this.energyRetries > oldRetries ? this.successiveRefinements + 1 : 0
        if (this.successiveRefinements >= 3) {
          this.minSteps = Math.min(4, 2 * this.minSteps)
          this.successiveRefinements = 0
        }
        if (k > 1) for (let i = 0; i < r.n; i++) r.stretch[i] *= k * k
        r.h = h
        r.time = r.ticks * h
        this.substeps = k
        return
      }
      this.retries++
      x.set(this.history)
      v.set(this.vel)
      r.lost = lost
      r.h = h
      r.ticks = ticks
      r.time = time
      this.D = D
      this.positive = positive
    }
    throw Error('No safe contact step at t=' + time)
  }
}
