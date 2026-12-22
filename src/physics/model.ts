import { bendAngle } from './angle.ts'
export type Method = 'PBD' | 'XPBD' | 'XPBD-block'
export const material = Object.freeze({
  length: 1.44,
  mass: 0.1,
  EA: 100,
  EI: 0.0001,
  diameter: 0.012,
}) // SI. Synthetic test profile, not measured nylon.
export type Material = { [K in keyof typeof material]: number } & {
  revision?: number
  gripK?: number
  refineTicks?: number
}
export const dt = 1 / 1920,
  passes = 4
export const grids = [96, 192, 384] as const
export const methods: Method[] = ['PBD', 'XPBD', 'XPBD-block']

export class Rope {
  n: number
  h: number
  method: Method
  mat: Material
  l: number
  x: Float64Array
  old: Float64Array
  v: Float64Array
  force: Float64Array
  m: Float64Array
  w: Float64Array
  stretch: Float64Array
  bend: Float64Array
  axis: Float64Array
  tangent: Float64Array
  upper: Float64Array
  rhs: Float64Array
  gradients: Float64Array
  second: Float64Array
  diag: Float64Array
  time = 0
  ticks = 0
  gravity = 0
  drag = 0
  lost = 0
  root = 0
  clamp = false
  constructor(n: number, method: Method = 'XPBD', mat: Material = material, h = dt) {
    if (
      !Number.isInteger(n) ||
      n < 2 ||
      ![...Object.values(mat), h].every((a) => a > 0 && Number.isFinite(a))
    )
      throw Error('Invalid SI parameters')
    this.n = n
    this.method = method
    this.mat = { ...mat }
    this.l = mat.length / n
    this.h = h
    const buf = () => new Float64Array(n + 1),
      vec = () => new Float64Array(3 * (n + 1))
    this.x = vec()
    this.v = vec()
    this.old = vec()
    this.force = vec()
    this.m = buf()
    this.w = buf()
    this.stretch = buf()
    this.bend = buf()
    this.tangent = vec()
    this.axis = vec()
    this.upper = buf()
    this.rhs = buf()
    this.gradients = new Float64Array(9 * n)
    this.second = buf()
    this.diag = buf()
    for (let i = 0; i <= n; i++) {
      this.x[3 * i] = this.l * i
      this.m[i] = (mat.mass / n) * (i === 0 || i === n ? 0.5 : 1)
      this.w[i] = 1 / this.m[i]
    }
  }
  pin(i: number, locked = true) {
    this.w[i] = locked ? 0 : 1 / this.m[i]
    if (locked) this.v.fill(0, i * 3, i * 3 + 3)
  }
  bendK(i: number) {
    return (this.mat.EI / this.l) * (this.clamp && i === this.root ? 2 : 1)
  }
}

// Classic PBD relaxation. Match a single isolated linear constraint
// after all passes to its implicit spring response, with no per-grid fit.
export function delta(pbd: boolean, C: number, lambda: number, W: number, a: number) {
  if (W === 0) return 0
  if (pbd) return (-(1 - Math.pow(a / (a + W), 1 / passes)) * C) / W
  return -(C + a * lambda) / (W + a)
}

function localLengths(r: Rope, dir: number) {
  const { x, w, l, n, stretch: s, h, root } = r,
    a = l / (r.mat.EA * h * h)
  for (let i = dir > 0 ? root : n - 1; i >= root && i < n; i += dir) {
    const j = 3 * i,
      X = x[j + 3] - x[j],
      Y = x[j + 4] - x[j + 1],
      Z = x[j + 5] - x[j + 2]
    const d = Math.sqrt(X * X + Y * Y + Z * Z)
    if (!(d > 1e-12)) throw Error('Collapsed edge')
    const dl = delta(r.method === 'PBD', d - l, s[i], w[i] + w[i + 1], a)
    s[i] += dl
    const u = (w[i] * dl) / d,
      b = (w[i + 1] * dl) / d
    x[j] -= u * X
    x[j + 1] -= u * Y
    x[j + 2] -= u * Z
    x[j + 3] += b * X
    x[j + 4] += b * Y
    x[j + 5] += b * Z
  }
}

// Additional XPBD variant. Solve (J W Jᵀ + alpha/h²) dλ for
// all distance constraints at once using tridiagonal elimination.
function blockLengths(r: Rope) {
  const { x, w, l, n, stretch: s, h, root, tangent: t, upper: u, rhs: b } = r
  const a = l / (r.mat.EA * h * h)
  for (let i = root; i < n; i++) {
    const j = i * 3
    const X = x[j + 3] - x[j],
      Y = x[j + 4] - x[j + 1],
      Z = x[j + 5] - x[j + 2]
    const d = Math.sqrt(X * X + Y * Y + Z * Z)
    if (!(d > 1e-12)) throw Error('Collapsed edge')
    t[j] = X / d
    t[j + 1] = Y / d
    t[j + 2] = Z / d
    b[i] = l - d - a * s[i]
  }
  let lower = 0
  for (let i = root; i < n; i++) {
    const j = i * 3
    const den = w[i] + w[i + 1] + a - (i > root ? lower * u[i - 1] : 0)
    b[i] = (b[i] - (i > root ? lower * b[i - 1] : 0)) / den
    lower = -w[i + 1] * (t[j] * t[j + 3] + t[j + 1] * t[j + 4] + t[j + 2] * t[j + 5])
    u[i] = lower / den
  }
  let dl = 0
  for (let i = n - 1; i >= root; i--) {
    dl = b[i] - u[i] * dl
    s[i] += dl
    for (let k = i * 3; k < i * 3 + 3; k++) {
      x[k] -= w[i] * dl * t[k]
      x[k + 3] += w[i + 1] * dl * t[k]
    }
  }
}

// Angle between two tangents. Orient the plane consistently within
// one step so an accumulated multiplier can change sign through zero.
function angles(r: Rope, dir: number) {
  const { x, w, n, bend: s, h, axis: v } = r,
    start = Math.max(1, r.root)
  const block = r.method === 'XPBD-block'
  if (block) {
    r.gradients.fill(0)
    r.rhs.fill(0)
  }
  let active = false
  for (let i = dir > 0 ? start : n - 1; i >= start && i < n; i += dir) {
    const j = i * 3,
      ax = x[j] - x[j - 3],
      ay = x[j + 1] - x[j - 2],
      az = x[j + 2] - x[j - 1]
    const bx = x[j + 3] - x[j],
      by = x[j + 4] - x[j + 1],
      bz = x[j + 5] - x[j + 2]
    let X = ay * bz - az * by,
      Y = az * bx - ax * bz,
      Z = ax * by - ay * bx
    const len = Math.sqrt(X * X + Y * Y + Z * Z),
      dot = ax * bx + ay * by + az * bz
    let theta = bendAngle(len, dot)
    if (len === 0) {
      if (dot <= 0) throw Error('Degenerate angle')
      if (s[i] === 0 && !block) continue
      if (s[i] === 0 && block) {
        // At zero curvature the projection plane is undefined.
        // Use the neighboring bending plane if known, otherwise XY.
        let k = j - 3
        if (v[k] === 0 && v[k + 1] === 0 && v[k + 2] === 0) k = j + 3
        let u = v[k],
          b = v[k + 1],
          c = v[k + 2]
        if (!u && !b && !c) {
          if (Math.abs(az) < Math.abs(ax) + Math.abs(ay)) c = 1
          else u = 1
        }
        const proj = (u * ax + b * ay + c * az) / dot
        const scale = dot / (ax * ax + ay * ay + az * az)
        u -= ax * proj * scale
        b -= ay * proj * scale
        c -= az * proj * scale
        const mag = Math.sqrt(u * u + b * b + c * c)
        if (mag < 1e-12) continue
        v[j] = u / mag
        v[j + 1] = b / mag
        v[j + 2] = c / mag
      }
      X = v[j]
      Y = v[j + 1]
      Z = v[j + 2]
    } else {
      const sign = X * v[j] + Y * v[j + 1] + Z * v[j + 2] < 0 ? -1 : 1
      theta *= sign
      v[j] = X *= sign / len
      v[j + 1] = Y *= sign / len
      v[j + 2] = Z *= sign / len
    }
    const aa = ax * ax + ay * ay + az * az,
      bb = bx * bx + by * by + bz * bz
    const p = (Y * az - Z * ay) / aa,
      q = (Z * ax - X * az) / aa,
      f = (X * ay - Y * ax) / aa
    const a = (Y * bz - Z * by) / bb,
      b = (Z * bx - X * bz) / bb,
      c = (X * by - Y * bx) / bb
    const W = w[i - 1] / aa + w[i + 1] / bb + w[i] * ((p + a) ** 2 + (q + b) ** 2 + (f + c) ** 2)
    if (block) {
      const G = r.gradients,
        k = 9 * i
      G[k] = p
      G[k + 1] = q
      G[k + 2] = f
      G[k + 3] = -p - a
      G[k + 4] = -q - b
      G[k + 5] = -f - c
      G[k + 6] = a
      G[k + 7] = b
      G[k + 8] = c
      r.rhs[i] = -theta - s[i] / (r.bendK(i) * h * h)
      if (r.rhs[i] !== 0) active = true
      continue
    }
    const dl = delta(r.method === 'PBD', theta, s[i], W, 1 / (r.bendK(i) * h * h))
    s[i] += dl
    const g = w[i - 1] * dl,
      m = w[i] * dl,
      e = w[i + 1] * dl
    x[j - 3] += g * p
    x[j - 2] += g * q
    x[j - 1] += g * f
    x[j] -= m * (p + a)
    x[j + 1] -= m * (q + b)
    x[j + 2] -= m * (f + c)
    x[j + 3] += e * a
    x[j + 4] += e * b
    x[j + 5] += e * c
  }
  if (active) solveBends(r, start)
}

// Symmetric pentadiagonal angle system. LDLᵀ with two subdiagonals.
function solveBends(r: Rope, start: number) {
  const { n, w, h, x, gradients: g, diag: D, upper: L, second: B, rhs: y } = r
  for (let i = start; i < n; i++) {
    const k = 9 * i
    let d = 1 / (r.bendK(i) * h * h),
      a = 0,
      b = 0
    for (let t = 0; t < 9; t++) {
      const p = w[i - 1 + Math.floor(t / 3)] * g[k + t]
      d += p * g[k + t]
      if (t < 6 && i > start) a += p * g[k - 6 + t]
      if (t < 3 && i > start + 1) b += p * g[k - 12 + t]
    }
    B[i] = L[i] = 0
    if (i > start + 1) {
      B[i] = b / D[i - 2]
      a -= b * L[i - 1]
      d -= b * B[i]
      y[i] -= B[i] * y[i - 2]
    }
    if (i > start) {
      L[i] = a / D[i - 1]
      d -= a * L[i]
      y[i] -= L[i] * y[i - 1]
    }
    D[i] = d
  }
  for (let i = n - 1; i >= start; i--) {
    const dl = y[i] / D[i] - (i + 1 < n ? L[i + 1] * y[i + 1] : 0) - (i + 2 < n ? B[i + 2] * y[i + 2] : 0)
    y[i] = dl
    r.bend[i] += dl
    for (let t = 0; t < 9; t++) x[3 * i - 3 + t] += w[i - 1 + Math.floor(t / 3)] * dl * g[9 * i + t]
  }
}

export interface StaticConstraints {
  bending(r: Rope, pass: number): void
  project(r: Rope, pass: number): void
}
export function step(r: Rope, contacts?: StaticConstraints) {
  const { x, v, old, h, w, m, force } = r
  old.set(x)
  r.stretch.fill(0)
  r.bend.fill(0)
  r.axis.fill(0)
  for (let i = r.root; i <= r.n; i++)
    if (w[i]) {
      for (let k = 3 * i; k < 3 * i + 3; k++) x[k] += h * (v[k] + h * force[k] * w[i])
      x[i * 3 + 1] -= r.gravity * h * h
    }
  for (let p = 0; p < passes; p++) {
    const dir = p % 2 ? -1 : 1
    if (r.method === 'XPBD-block') blockLengths(r)
    else localLengths(r, dir)
    if (contacts) contacts.bending(r, p)
    else angles(r, dir)
    contacts?.project(r, p)
  }
  const damping = Math.exp(-r.drag * h)
  for (let i = r.root; i <= r.n; i++)
    if (w[i]) {
      for (let k = 3 * i; k < 3 * i + 3; k++) {
        const speed = (x[k] - old[k]) / h
        r.lost += 0.5 * m[i] * speed * speed * (1 - damping * damping)
        v[k] = speed * damping
      }
    }
  r.time = ++r.ticks * h
}
