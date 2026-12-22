import { bendAngle } from './angle.ts'
import type { Rope } from './model.ts'

// Solve for vector displacements, not an angular
// multiplier whose direction becomes ambiguous when curvature vanishes.
// Use a constant isotropic small-angle Hessian as a preconditioner,
// and the exact angle-energy gradient at the current iterate.
export class Bending {
  D: Float64Array
  A: Float64Array
  B: Float64Array
  rhs: Float64Array
  corr: Float64Array
  last: Rope | null = null
  timeStep = 0
  constructor(n: number) {
    this.D = new Float64Array(n + 1)
    this.A = this.D.slice()
    this.B = this.D.slice()
    this.rhs = new Float64Array(3 * (n + 1))
    this.corr = this.rhs.slice()
  }
  factor(r: Rope) {
    const { D, A, B } = this,
      { m, n, h } = r
    const k = r.mat.EI / r.l ** 3
    // LDL^T of M/h² + (EI/l³) H^T H for H = [1,-2,1].
    for (let i = 0; i <= n; i++) {
      const d = (i > 1 ? 1 : 0) + (i > 0 && i < n ? 4 : 0) + (i < n - 1 ? 1 : 0)
      const b = i > 1 && r.w[i] && r.w[i - 2] ? k : 0
      const a =
        i && r.w[i] && r.w[i - 1]
          ? -2 * k * ((i > 1 ? 1 : 0) + (i > 0 && i < n ? 1 : 0)) - (i > 1 ? b * A[i - 1] : 0)
          : 0
      B[i] = i > 1 ? b / D[i - 2] : 0
      A[i] = i ? a / D[i - 1] : 0
      D[i] = m[i] / (h * h) + d * k - a * A[i] - b * B[i]
    }
    this.last = r
    this.timeStep = h
  }
  solve(r: Rope, pass: number) {
    if (this.last !== r || this.timeStep !== r.h) this.factor(r)
    const { D, A, B, rhs: y, corr } = this,
      { n, x, h, m } = r
    if (!pass) corr.fill(0)
    const k = r.mat.EI / r.l
    for (let j = 0; j < y.length; j++) y[j] = (-m[Math.floor(j / 3)] * corr[j]) / (h * h)
    for (let j = 3; j < 3 * n; j += 3) {
      const a = x[j] - x[j - 3],
        b = x[j + 1] - x[j - 2],
        c = x[j + 2] - x[j - 1]
      const d = x[j + 3] - x[j],
        e = x[j + 4] - x[j + 1],
        f = x[j + 5] - x[j + 2]
      const X = b * f - c * e,
        Y = c * d - a * f,
        Z = a * e - b * d
      const len = Math.sqrt(X * X + Y * Y + Z * Z),
        dot = a * d + b * e + c * f
      if (!len) {
        if (dot <= 0) throw Error('Degenerate hinge')
        continue
      }
      const factor = (-k * bendAngle(len, dot)) / len
      const u = factor / (a * a + b * b + c * c),
        v = factor / (d * d + e * e + f * f)
      const p = u * (Y * c - Z * b),
        q = u * (Z * a - X * c),
        s = u * (X * b - Y * a)
      const t = v * (Y * f - Z * e),
        l = v * (Z * d - X * f),
        z = v * (X * e - Y * d)
      y[j - 3] += p
      y[j - 2] += q
      y[j - 1] += s
      y[j] -= p + t
      y[j + 1] -= q + l
      y[j + 2] -= s + z
      y[j + 3] += t
      y[j + 4] += l
      y[j + 5] += z
    }
    for (let i = 1; i <= n; i++)
      for (let j = 3 * i; j < 3 * i + 3; j++) y[j] -= A[i] * y[j - 3] + (i > 1 ? B[i] * y[j - 6] : 0)
    for (let i = n; i >= 0; i--)
      for (let j = 3 * i; j < 3 * i + 3; j++) {
        const delta = r.w[i]
          ? y[j] / D[i] - (i < n ? A[i + 1] * y[j + 3] : 0) - (i < n - 1 ? B[i + 2] * y[j + 6] : 0)
          : 0
        y[j] = delta
        corr[j] += delta
        x[j] += delta
      }
  }
}
