import type { Rope } from './model.ts'
import { shape } from './selfScenes.ts'

export const samples = ['hanging', 'loose', 'turns', 'bundle', 'tension', 'relax'] as const
export type Sample = (typeof samples)[number]
export function isSample(id: string): id is Sample {
  return samples.includes(id as Sample)
}
export function loaded(id: string) {
  return id === 'tension' || id === 'relax' || id === 'bundle'
}

// One open, continuous centreline. Constant pitch, exact arclength in the continuum.
export function coil(r: Rope, turns: number) {
  const pitch = r.mat.diameter + 0.001,
    angle = 2 * Math.PI * turns
  const radius = Math.sqrt(r.mat.length ** 2 - (pitch * turns) ** 2) / angle
  for (let i = 0; i <= r.n; i++) {
    const a = angle * (i / r.n - 0.5)
    r.x.set(
      [radius * Math.sin(a), r.mat.diameter / 2 + (turns * pitch * i) / r.n, radius * Math.cos(a)],
      3 * i,
    )
  }
}
export function initialize(r: Rope, id: Sample) {
  if (id === 'hanging') {
    for (let i = 0; i <= r.n; i++) r.x.set([0, r.mat.length + 0.12 - r.l * i, 0], 3 * i)
    r.pin(0)
  } else if (id === 'turns') coil(r, 3)
  else if (id === 'loose') coil(r, 1.18)
  else {
    shape(r, (t) => {
      const u = 0.2 + t * (2 * Math.PI - 0.4),
        R = 2 + 0.65 * Math.cos(5 * u)
      return [R * Math.sin(2 * u), 0.22 * Math.sin(5 * u), R * Math.cos(2 * u)]
    })
    let y = Infinity
    for (let i = 1; i < r.x.length; i += 3) y = Math.min(y, r.x[i])
    for (let i = 1; i < r.x.length; i += 3) r.x[i] += r.mat.diameter / 2 - y
    if (id !== 'bundle') r.pin(0)
  }
}

// Boundary force in N. No coordinates or velocities are prescribed.
export function cycle(t: number) {
  if (t < 2) return Math.min(t, 1.5)
  if (t < 3.5) return Math.max(0, 1.5 - 3 * (t - 2))
  if (t < 10) return Math.min(1.5, 1.5 * (t - 3.5))
  return Math.max(0, 1.5 - 3 * (t - 10))
}
export function command(id: string, time: number) {
  if (id === 'relax') return time < 2.5 ? cycle(time) : 0
  return id === 'tension' ? Math.min(time, 1.5) : 0
}
