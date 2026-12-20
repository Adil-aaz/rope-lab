import { Rope } from './model.ts'
import { Contact } from './contact.ts'
import type { Surface } from './geometry.ts'
export type Trial = 'floor' | 'wrap' | 'box'
export const floor: Surface = { kind: 'floor' }
export const post: Surface = { kind: 'cylinder', radius: 0.18, half: 0.24 }
export const box: Surface = { kind: 'box', halfX: 0.27, half: 0.14, halfZ: 0.27 }
export function line(n: number, s: Surface, height: number, mu = 0.4, k = 0.3) {
  const r = new Rope(n, 'XPBD-block')
  for (let i = 0; i <= n; i++) {
    r.x[3 * i] -= r.mat.length / 2
    r.x[3 * i + 1] = height
  }
  r.gravity = 9.81
  return { r, c: new Contact(n, s, mu, k) }
}
export function wrap(n: number, speed = 0, mu = 0.4, k = 0.3) {
  const { r, c } = line(n, post, 0, mu, k)
  r.gravity = 0
  const pitch = r.l * (1 + 0.25 / r.mat.EA)
  const a = 0.18 + r.mat.diameter / 2,
    angle = 2 * Math.atan(pitch / (2 * a))
  // Approximate elastica at lift-off instead of a kink between arc and tails.
  // This sets initial positions only. No ongoing trajectory constraint.
  const width = Math.sqrt(r.mat.EI / 0.25) / a,
    end = Math.PI / 2 - width
  const theta = (u: number) => (u <= end ? u : Math.PI / 2 - width * Math.exp(-(u - end) / width))
  let X = 0,
    Z = a / Math.cos(angle / 2)
  for (let i = 0; i <= n / 2; i++) {
    const turn = theta(i * angle)
    for (const sign of [-1, 1]) {
      const j = 3 * (n / 2 + sign * i)
      r.x[j] = sign * X
      r.x[j + 2] = Z
      r.v[j] = speed * Math.cos(turn)
      r.v[j + 2] = -sign * speed * Math.sin(turn)
    }
    const mid = theta((i + 0.5) * angle)
    X += pitch * Math.cos(mid)
    Z -= pitch * Math.sin(mid)
  }
  r.force[2] = r.force[3 * n + 2] = -0.25
  return { r, c }
}
export function load(r: Rope, accel: number) {
  for (let i = 0; i <= r.n; i++) r.force[3 * i + 2] = r.m[i] * accel
}
export function demo(id: Trial, n: number) {
  if (id === 'wrap') return wrap(n, 0.36)
  if (id === 'box') {
    const { r, c } = line(n, box, 0.21)
    for (let i = 0; i <= n; i++) r.v[3 * i + 2] = 0.3
    return { r, c }
  }
  return line(n, floor, 0.18)
}
