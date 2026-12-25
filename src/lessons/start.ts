import type { Rope } from '../physics/model.ts'
// Symmetric, single planar bend with two straight arms. No crossing or initial strain.
export function openBend(r: Rope, halfArc = 14) {
  const l = r.l,
    n = r.n,
    theta = Math.PI / (2 * halfArc),
    R = l / (2 * Math.sin(theta / 2)),
    mid = n / 2
  for (let i = 0; i <= n; i++) {
    const d = i - mid,
      a = Math.max(-halfArc, Math.min(halfArc, d)) * theta
    r.x.set(
      [
        R * Math.sin(a),
        r.mat.diameter / 2,
        -0.1 - R * Math.cos(a) + Math.max(0, Math.abs(d) - halfArc) * l,
      ],
      i * 3,
    )
  }
}
