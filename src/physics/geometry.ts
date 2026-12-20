// One static convex primitive centered at the origin. Q maps world to body.
export type Shape =
  | { kind: 'floor' }
  | { kind: 'cylinder'; radius: number; half: number }
  | { kind: 'box'; halfX: number; half: number; halfZ: number }
export type Surface = Shape & { Q?: number[] }
export class Hit {
  d = Infinity
  x = 0
  y = 1
  z = 0
  t = 0
  set(d: number, x: number, y: number, z: number, t = 0) {
    this.d = d
    this.x = x
    this.y = y
    this.z = z
    this.t = t
  }
  copy(a: Hit, t = a.t) {
    this.set(a.d, a.x, a.y, a.z, t)
  }
}
function sign(x: number) {
  return x < 0 ? -1 : 1
}
export function point(s: Surface, X: number, Y: number, Z: number, o: Hit) {
  const q = s.Q
  const x = q ? q[0] * X + q[1] * Y + q[2] * Z : X,
    y = q ? q[3] * X + q[4] * Y + q[5] * Z : Y,
    z = q ? q[6] * X + q[7] * Y + q[8] * Z : Z
  if (s.kind === 'floor') o.set(y, 0, 1, 0)
  else {
    const cy = Math.abs(y) - s.half
    let dx = 0,
      dz = 0
    if (s.kind === 'cylinder') {
      const a = Math.sqrt(x * x + z * z),
        radial = a - s.radius
      if (radial <= 0 && cy <= 0) {
        if (cy >= radial) o.set(cy, 0, sign(y), 0)
        else o.set(radial, a ? x / a : 1, 0, a ? z / a : 0)
      } else if (radial > 0) {
        dx = (x * radial) / a
        dz = (z * radial) / a
      }
    } else {
      const cx = Math.abs(x) - s.halfX,
        cz = Math.abs(z) - s.halfZ
      if (cx <= 0 && cy <= 0 && cz <= 0) {
        if (cy >= cx && cy >= cz) o.set(cy, 0, sign(y), 0)
        else if (cx >= cz) o.set(cx, sign(x), 0, 0)
        else o.set(cz, 0, 0, sign(z))
      } else {
        dx = sign(x) * Math.max(0, cx)
        dz = sign(z) * Math.max(0, cz)
      }
    }
    const dy = sign(y) * Math.max(0, cy),
      d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (d > 0) o.set(d, dx / d, dy / d, dz / d)
  }
  if (q) {
    const { x: a, y: b, z: c } = o
    o.x = q[0] * a + q[3] * b + q[6] * c
    o.y = q[1] * a + q[4] * b + q[7] * c
    o.z = q[2] * a + q[5] * b + q[8] * c
  }
}

// Distance to a convex solid is convex along an exterior segment.
// Endpoint support planes reject features with no interior minimum.
// For cap/rim transitions and box corners bisect the directional derivative.
export function edge(s: Surface, x: Float64Array, j: number, a: Hit, b: Hit, o: Hit) {
  const X = x[j],
    Y = x[j + 1],
    Z = x[j + 2],
    dx = x[j + 3] - X,
    dy = x[j + 4] - Y,
    dz = x[j + 5] - Z
  if (a.d <= b.d) o.copy(a, 0)
  else o.copy(b, 1)
  if (
    s.kind === 'floor' ||
    a.x * dx + a.y * dy + a.z * dz >= -1e-14 ||
    b.x * dx + b.y * dy + b.z * dz <= 1e-14
  )
    return
  if (s.kind === 'cylinder' && !s.Q && Math.max(Math.abs(Y), Math.abs(Y + dy)) <= s.half) {
    const t = Math.max(0, Math.min(1, -(X * dx + Z * dz) / (dx * dx + dz * dz)))
    point(s, X + t * dx, Y + t * dy, Z + t * dz, o)
    o.t = t
    return
  }
  let lo = 0,
    hi = 1
  for (let i = 0; i < 28; i++) {
    const t = (lo + hi) * 0.5
    point(s, X + t * dx, Y + t * dy, Z + t * dz, o)
    o.t = t
    const slope = o.x * dx + o.y * dy + o.z * dz
    if (Math.abs(slope) < 1e-14) break
    if (slope > 0) hi = t
    else lo = t
  }
}
export class Queries {
  nodes: Hit[]
  inside = new Hit()
  constructor(n: number) {
    this.nodes = Array.from({ length: n + 1 }, () => new Hit())
  }
  minimum(s: Surface, x: Float64Array) {
    const a = this.nodes
    let d = Infinity
    for (let i = 0; i < a.length; i++) {
      const j = 3 * i
      point(s, x[j], x[j + 1], x[j + 2], a[i])
      d = Math.min(d, a[i].d)
      if (i > 0 && s.kind !== 'floor') {
        edge(s, x, j - 3, a[i - 1], a[i], this.inside)
        d = Math.min(d, this.inside.d)
      }
    }
    return d
  }
}
