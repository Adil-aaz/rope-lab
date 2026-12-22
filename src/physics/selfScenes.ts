import { Rope, material, type Material } from './model.ts'
import { SelfContact } from './self.ts'

export const scenarios = ['cross', 'parallel', 'slide', 'loop', 'many'] as const
export type SelfScene = (typeof scenarios)[number]
const pi = Math.PI
type Vec = [number, number, number]

// Invert arclength of a construction curve once. The solver has no
// access to this curve after the initial coordinates have been sampled.
export function shape(r: Rope, point: (t: number) => Vec) {
  const M = 8192,
    arc = new Float64Array(M + 1)
  let p = point(0)
  for (let k = 1; k <= M; k++) {
    const q = point(k / M)
    arc[k] = arc[k - 1] + Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
    p = q
  }
  const scale = r.mat.length / arc[M]
  let k = 1
  for (let i = 0; i <= r.n; i++) {
    const s = (i * arc[M]) / r.n
    while (k < M && arc[k] < s) k++
    const v = point((k - 1 + (s - arc[k - 1]) / (arc[k] - arc[k - 1])) / M)
    for (let j = 0; j < 3; j++) r.x[3 * i + j] = v[j] * scale
  }
}
function eye(t: number, gap: number): Vec {
  const R = 0.135,
    A = 0.72 - R * 0.75 * pi,
    s = (t - 0.5) * 1.44,
    u = Math.abs(s),
    b = Math.min(0.75 * pi, u / R),
    a = Math.max(0, u - (0.72 - A))
  return [
    Math.sign(s) * (R * Math.sin(b) + a * Math.cos(b)),
    R * Math.cos(b) - a * Math.sin(b) + 0.055,
    -0.5 * gap * Math.sign(s) * Math.sin((2 * b) / 3),
  ]
}
function hairpin(t: number): Vec {
  const h = Math.abs(t - 0.5) * 2,
    sign = t < 0.5 ? 1 : -1
  if (h < 0.2) {
    const a = ((h / 0.2) * pi) / 2
    return [0.17 + 0.085 * Math.cos(a), sign * 0.085 * Math.sin(a), 0]
  }
  // Half-length = quarter-circle + smooth shoulder + straight arm.
  const x = 0.17 - ((h - 0.2) * armRun) / 0.8,
    u = Math.max(0, x / 0.17),
    y = 0.006 + 0.079 * u * u * (3 - 2 * u)
  return [x, sign * (y - 0.00015 * Math.min(0, x)), 0]
}
let armRun = 0.72 - (0.085 * pi) / 2
for (let k = 0; k < 1024; k++) {
  const u = (k + 0.5) / 1024
  armRun -= (Math.hypot(0.17, 0.079 * 6 * u * (1 - u)) - 0.17) / 1024
}
export function sceneC(
  id: SelfScene,
  n: number,
  gap = id === 'loop' ? 0.034 : 0.012,
  mat: Material = material,
) {
  const r = new Rope(n, 'XPBD-block', mat),
    c = new SelfContact(r)
  if (id === 'loop' || id === 'cross') {
    shape(r, (t) => eye(t, gap))
    r.pin(0)
    r.pin(n)
    r.drag = 14
    for (let i = 1; i < n; i++)
      if (Math.min(i, n - i) < 0.23 * n) r.force[3 * i + 2] = Math.sign(i - 0.5 * n) * r.m[i] * 5
  } else if (id === 'many') {
    const turns = 2.5
    shape(r, (t) => [
      0.09165 * Math.cos(2 * pi * turns * t),
      0.09165 * Math.sin(2 * pi * turns * t),
      0.013 * turns * (t - 0.5),
    ])
    r.drag = 18
    for (let i = 0; i <= n; i++) r.force[3 * i + 2] = r.m[i] * 14 * (0.5 - i / n)
  } else {
    shape(r, hairpin)
    for (let i = 0; i <= n; i++) {
      const j = 3 * i
      if (r.x[j] < 0) r.force[j + 1] = -Math.sign(r.x[j + 1]) * r.m[i] * 8
      if (id === 'slide') {
        const a = 3 * Math.max(0, i - 1),
          b = 3 * Math.min(n, i + 1)
        const u = r.x[b] - r.x[a],
          v = r.x[b + 1] - r.x[a + 1]
        r.v[j] = (0.4 * u) / Math.hypot(u, v)
        r.v[j + 1] = (0.4 * v) / Math.hypot(u, v)
      }
    }
    r.drag = id === 'slide' ? 0 : 12
  }
  return { r, c }
}
