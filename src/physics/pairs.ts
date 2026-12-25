// A topology BVH. Leaves follow material order, so disjoint subtrees
// have ordered index ranges even after folding the rope.
export class Pairs {
  n: number
  base = 1
  box: Float64Array
  first: Int32Array
  last: Int32Array
  keys: number[] = []
  skip: number
  reach = 0
  constructor(n: number, l: number, d: number) {
    this.n = n
    this.skip = Math.ceil(d / l - 1e-12)
    while (this.base < n) this.base *= 2
    this.box = new Float64Array(12 * this.base)
    this.first = new Int32Array(2 * this.base)
    this.last = new Int32Array(2 * this.base)
    for (let i = 0; i < this.base; i++) this.first[i + this.base] = this.last[i + this.base] = i
    for (let a = this.base - 1; a > 0; a--) {
      this.first[a] = this.first[2 * a]
      this.last[a] = Math.min(n - 1, this.last[2 * a + 1])
    }
  }
  find(old: Float64Array, x: Float64Array, reach: number) {
    const { base, n, box: b, keys } = this
    this.reach = reach
    keys.length = 0
    // Consecutive capsules share an endpoint. Compute its swept bounds once.
    // Only the construction order changes, not the boxes or traversal order.
    for (let k = 0; k < 3; k++) {
      let low = Math.min(old[k], x[k]), high = Math.max(old[k], x[k])
      for (let i = 0, j = k + 3, u = 6 * base + k; i < n; i++, j += 3, u += 6) {
        const nextLow = Math.min(old[j], x[j]), nextHigh = Math.max(old[j], x[j])
        b[u] = Math.min(low, nextLow)
        b[u + 3] = Math.max(high, nextHigh)
        low = nextLow
        high = nextHigh
      }
    }
    for (let i = base - 1; i > 0; i--) {
      if (this.first[i] >= n) continue
      for (let k = 0; k < 3; k++) {
        const j = i * 6 + k,
          u = i * 12 + k
        b[j] = Math.min(b[u], b[u + 6])
        b[j + 3] = Math.max(b[u + 3], b[u + 9])
      }
    }
    this.visit(1, 1)
    return keys
  }
  visit(a: number, b: number) {
    if (this.first[b] >= this.n || this.last[b] - this.first[a] <= this.skip) return
    if (a === b) {
      this.visit(2 * a, 2 * a)
      this.visit(2 * a, 2 * a + 1)
      this.visit(2 * a + 1, 2 * a + 1)
      return
    }
    const t = this.box,
      u = a * 6,
      v = b * 6,
      d = this.reach
    for (let k = 0; k < 3; k++) if (t[u + k] - t[v + k + 3] > d || t[v + k] - t[u + k + 3] > d) return
    if (a >= this.base && b >= this.base) this.keys.push((a - this.base) * this.n + b - this.base)
    else if (a <= b && a < this.base) {
      this.visit(2 * a, b)
      this.visit(2 * a + 1, b)
    } else {
      this.visit(a, 2 * b)
      this.visit(a, 2 * b + 1)
    }
  }
}

const clamp = (x: number) => Math.max(0, Math.min(1, x))
export class Closest {
  s = 0
  t = 0
  d = 0
  nx = 0
  ny = 0
  nz = 0
  // Test the four box boundaries and the interior stationary point.
  // Cross products avoid subtracting nearly equal squared dot products.
  measure(x: Float64Array, i: number, j: number) {
    const a = 3 * i,
      b = 3 * j,
      X = x[a] - x[b],
      Y = x[a + 1] - x[b + 1],
      Z = x[a + 2] - x[b + 2],
      u = x[a + 3] - x[a],
      v = x[a + 4] - x[a + 1],
      w = x[a + 5] - x[a + 2],
      p = x[b + 3] - x[b],
      q = x[b + 4] - x[b + 1],
      r = x[b + 5] - x[b + 2],
      A = u * u + v * v + w * w,
      B = u * p + v * q + w * r,
      C = p * p + q * q + r * r,
      D = X * u + Y * v + Z * w,
      E = X * p + Y * q + Z * r,
      l = v * r - w * q,
      m = w * p - u * r,
      n = u * q - v * p,
      det = l * l + m * m + n * n
    // Fixed candidate order preserves ties at shared vertices. Use scalar
    // locals until all five features have been compared.
    let bs = 0,
      bt = C ? clamp((E + 0 * B) / C) : 0
    let dx = X + bs * u - bt * p,
      dy = Y + bs * v - bt * q,
      dz = Z + bs * w - bt * r
    let best = dx * dx + dy * dy + dz * dz
    let s = 1,
      t = C ? clamp((E + B) / C) : 0
    dx = X + s * u - t * p
    dy = Y + s * v - t * q
    dz = Z + s * w - t * r
    let f = dx * dx + dy * dy + dz * dz
    if (f < best) {
      best = f
      bs = s
      bt = t
    }
    for (let end = 0; end <= 1; end++) {
      t = end
      s = A ? clamp((t * B - D) / A) : 0
      dx = X + s * u - t * p
      dy = Y + s * v - t * q
      dz = Z + s * w - t * r
      f = dx * dx + dy * dy + dz * dz
      if (f < best) {
        best = f
        bs = s
        bt = t
      }
    }
    if (det > 1e-28 * A * C) {
      s = ((q * Z - r * Y) * l + (r * X - p * Z) * m + (p * Y - q * X) * n) / det
      t = ((v * Z - w * Y) * l + (w * X - u * Z) * m + (u * Y - v * X) * n) / det
      if (s >= 0 && s <= 1 && t >= 0 && t <= 1) {
        dx = X + s * u - t * p
        dy = Y + s * v - t * q
        dz = Z + s * w - t * r
        f = dx * dx + dy * dy + dz * dz
        if (f < best) {
          best = f
          bs = s
          bt = t
        }
      }
    }
    this.s = bs
    this.t = bt
    this.nx = X + bs * u - bt * p
    this.ny = Y + bs * v - bt * q
    this.nz = Z + bs * w - bt * r
    this.d = Math.sqrt(best)
    if (this.d > 1e-13) {
      this.nx /= this.d
      this.ny /= this.d
      this.nz /= this.d
    } else if (det > 1e-24 * A * C) {
      const len = Math.sqrt(det)
      this.nx = l / len
      this.ny = m / len
      this.nz = n / len
    } else {
      // Coincident parallel axes have no unique separating normal.
      const h = Math.abs(u) > Math.abs(v) ? Math.sqrt(u * u + w * w) : Math.sqrt(v * v + w * w)
      this.nx = h ? (Math.abs(u) > Math.abs(v) ? -w / h : 0) : 1
      this.ny = h ? (Math.abs(u) > Math.abs(v) ? 0 : -w / h) : 0
      this.nz = h ? (Math.abs(u) > Math.abs(v) ? u / h : v / h) : 0
    }
    return this.d
  }
}
