import { bendAngle } from './angle.ts'
import type { Rope } from './model.ts'

export function metrics(r: Rope) {
  const { x, v, n, m, h, mat, l } = r
  let kinetic = 0,
    axial = 0,
    bending = 0,
    potential = 0,
    length = 0,
    strain = 0,
    residual = 0,
    bendResidual = 0
  let ax = 0,
    ay = 0,
    az = 0
  for (let i = 0; i <= n; i++) {
    const j = i * 3
    kinetic += 0.5 * m[i] * (v[j] ** 2 + v[j + 1] ** 2 + v[j + 2] ** 2)
    potential += r.gravity * m[i] * x[j + 1]
    if (i === n) break
    const X = x[j + 3] - x[j],
      Y = x[j + 4] - x[j + 1],
      Z = x[j + 5] - x[j + 2]
    const d = Math.sqrt(X * X + Y * Y + Z * Z)
    length += d
    const eps = (d - l) / l
    axial += 0.5 * mat.EA * l * eps ** 2
    strain = Math.max(strain, Math.abs(eps))
    residual = Math.max(residual, Math.abs(eps + r.stretch[i] / (mat.EA * h * h)))
    if (i > 0) {
      const theta = bendAngle(
        Math.sqrt((ay * Z - az * Y) ** 2 + (az * X - ax * Z) ** 2 + (ax * Y - ay * X) ** 2),
        ax * X + ay * Y + az * Z,
      )
      bending += 0.5 * r.bendK(i) * theta ** 2
      const orientation =
        (ay * Z - az * Y) * r.axis[j] +
        (az * X - ax * Z) * r.axis[j + 1] +
        (ax * Y - ay * X) * r.axis[j + 2]
      bendResidual = Math.max(
        bendResidual,
        Math.abs((orientation < 0 ? -theta : theta) + r.bend[i] / (r.bendK(i) * h * h)),
      )
    }
    ax = X
    ay = Y
    az = Z
  }
  const total = kinetic + axial + bending + potential
  if (!Number.isFinite(total + strain + residual + bendResidual)) throw Error('Nonfinite state')
  return {
    kinetic,
    axial,
    bending,
    potential,
    total,
    length,
    strain,
    residual: r.method === 'PBD' ? null : residual,
    bendResidual: r.method === 'PBD' ? null : bendResidual,
    left: -r.stretch[r.root] / h ** 2,
    right: -r.stretch[n - 1] / h ** 2,
    rms: Math.sqrt((2 * kinetic) / mat.mass),
    loss: r.lost,
  }
}
