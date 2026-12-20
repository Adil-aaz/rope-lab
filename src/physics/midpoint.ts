import { Rope, step } from './model.ts'

// Optional A4 diagnostic only. The free collinear release is linear.
// Use the same 3D XPBD block solver for the implicit midpoint stage.
// No energy correction, renormalization or imposed motion.
export class MidpointRelease {
  stage: Rope
  constructor(r: Rope) {
    if (r.method !== 'XPBD-block' || r.drag || r.gravity || r.force.some((x) => x !== 0))
      throw Error('Only undamped A4')
    this.stage = new Rope(r.n, r.method, r.mat, r.h / 2)
    this.stage.w.set(r.w)
  }
  advance(r: Rope) {
    const s = this.stage
    s.x.set(r.x)
    s.v.set(r.v)
    step(s)
    r.old.set(r.x)
    for (let j = 0; j < r.x.length; j++) {
      r.x[j] = 2 * s.x[j] - r.old[j]
      r.v[j] = 2 * s.v[j] - r.v[j]
    }
    for (let i = 0; i < r.n; i++) {
      r.stretch[i] = 4 * s.stretch[i]
      r.bend[i] = 4 * s.bend[i]
    }
    r.axis.set(s.axis)
    r.time = ++r.ticks * r.h
  }
}
