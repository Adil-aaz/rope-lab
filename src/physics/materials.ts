import { material, type Material } from './model.ts'

const common = { density: material.mass / material.length, diameter: material.diameter }
export const profiles = {
  Flexible: { ...common, EA: 150, EI: 1e-5 },
  Standard: { ...common, EA: material.EA, EI: material.EI },
  Stiff: { ...common, EA: 200, EI: 3e-4 },
} as const
export type Profile = keyof typeof profiles
export function sample(name: Profile, length: number = material.length): Material {
  const { density, diameter, EA, EI } = profiles[name]
  return { length, mass: length * density, diameter, EA, EI }
}
// Versioned numeric fields travel with the SI parameters in every capture.
// A missing revision retains the original 03E / 04A grip and time stepping.
export function workshopMaterial(classic = false): Material {
  const a = sample('Flexible')
  return classic ? a : { ...a, revision: 401, mass: 0.122 * a.length, EA: 900, gripK: 230, refineTicks: 8 }
}
