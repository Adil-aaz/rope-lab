import { Rope, material, dt, step, type Material, type Method } from './model.ts'
export type Scene = 'sag' | 'A1' | 'A2' | 'A3' | 'A4'
export function create(id: Scene, n: number, method: Method, mat: Material = material, h = dt) {
  const r = new Rope(n, method, mat, h)
  const { x, l } = r
  r.pin(0)
  if (id === 'sag') {
    // Start with uniform segment lengths on a tilted arc.
    for (let i = 1; i <= n; i++) {
      const a = 2.2 * ((i - 0.5) / n - 0.5),
        j = 3 * i
      x[j] = x[j - 3] + l * Math.cos(a)
      x[j + 1] = x[j - 2] + l * Math.sin(a) * 0.6
      x[j + 2] = x[j - 1] + l * Math.sin(a) * 0.8
    }
    r.pin(n)
    r.gravity = 9.81
    r.drag = 0.42
  } else if (id === 'A1') {
    for (let i = 1; i <= n; i++) {
      x[3 * i] = 0
      x[3 * i + 1] = -l * i
    }
    r.gravity = 9.81
    r.drag = 14
  } else if (id === 'A2') {
    r.pin(n)
    r.drag = 12
  } else if (id === 'A3') {
    r.root = (n * 7) / 8
    r.clamp = true
    for (let i = 1; i <= r.root; i++) r.pin(i)
    r.force[n * 3 + 1] = -0.00025
    r.drag = 7
  } else {
    for (let i = 1; i <= n; i++) x[i * 3] *= 1.02
    // Initial uniformly stretched equilibrium. Right pin released at t=0.
  }
  return r
}
export function advance(r: Rope, id: Scene) {
  if (id === 'A2') {
    const t = r.time + r.h
    r.x[3 * r.n] = r.mat.length * (1 + 0.01 * (Math.min(1, t / 2) + Math.min(1, Math.max(0, (t - 12) / 2))))
  }
  step(r)
}
