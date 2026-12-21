import { Rope, step } from '../src/physics/model.ts'
import { Bending } from '../src/physics/vectorBend.ts'
import { metrics } from '../src/physics/metrics.ts'
import { profiles, sample } from '../src/physics/materials.ts'
import { SelfContact } from '../src/physics/self.ts'
import { bench, at, dist } from '../src/physics/manipulation.ts'
import { coil } from '../src/physics/bundle.ts'
import { experiment } from './checks03b.mjs'
import { drift } from './bundle03c.mjs'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const names = Object.keys(profiles)
function free(r, duration) {
  const b = new Bending(r.n)
  const constraints = { bending: (r, p) => b.solve(r, p), project() {} }
  let peakStrain = 0
  for (let i = 0; i < duration * 1920; i++) {
    step(r, constraints)
    peakStrain = Math.max(peakStrain, metrics(r).strain)
  }
  return peakStrain
}
export function bend(name, F, EA = profiles[name].EA) {
  const mat = { ...sample(name, 13 * 0.0075), EA },
    r = new Rope(13, 'XPBD-block', mat)
  r.pin(0)
  r.pin(1)
  r.force[3 * r.n + 1] = -F
  r.drag = 6
  const strain = free(r, 4)
  const exact = (F * r.l ** 3 * 650) / r.mat.EI,
    tip = -r.x[3 * r.n + 1],
    error = Math.abs(tip / exact - 1)
  return { name, F, EA, EI: r.mat.EI, tip, exact, error, strain, pass: error <= 0.05 && strain < 0.5 }
}
export function extend(EA, F) {
  const r = new Rope(96, 'XPBD-block', { ...sample('Standard'), EA })
  r.pin(0)
  r.force[288] = F
  r.drag = 12
  const strain = free(r, 1.5)
  const exact = F / EA,
    actual = metrics(r).length / r.mat.length - 1,
    error = Math.abs(actual / exact - 1)
  return { EA, F, actual, exact, error, strain, pass: error <= 0.02 && strain < 0.5 }
}
export function M01() {
  const loads = [0.000025, 0.00005, 0.0001]
  const fixed = names.map((name) => loads.map((F) => bend(name, F, 100)))
  const byProfile = names.map((name) => loads.map((F) => bend(name, F)))
  const axial = [75, 100, 150, 200].flatMap((EA) => [0.25, 1, 2].map((F) => extend(EA, F)))
  return {
    fixed,
    byProfile,
    axial,
    pass:
      [fixed, byProfile].every(
        (group) =>
          group.every((a) => a.every((q, i) => q.pass && (!i || q.tip > a[i - 1].tip))) &&
          group[0].every((q, i) => q.tip > 5 * group[1][i].tip),
      ) && axial.every((q) => q.pass),
  }
}
export function sag(name, L, massRatio = 1) {
  const mat = sample(name, L)
  mat.mass *= massRatio
  const r = new Rope(Math.round(L / 0.0075), 'XPBD-block', mat),
    c = new SelfContact(r),
    e = experiment({ r, c })
  for (let i = 0; i <= r.n; i++) r.x[3 * i + 1] = 1
  r.pin(0)
  r.gravity = 9.81
  r.drag = 4
  let early, late, error
  try {
    while (r.ticks < 3840) {
      e.advance()
      if (r.ticks === 384 || r.ticks === 3840) {
        const state = { drop: 1 - r.x[3 * r.n + 1], bending: metrics(r).bending, shape: Array.from(r.x) }
        if (r.ticks === 384) early = state
        else late = state
      }
    }
  } catch (err) {
    error = String(err)
  }
  const q = e.report()
  return {
    name,
    L,
    massRatio,
    early,
    late,
    error,
    ...q,
    pass: !error && q.safe && q.minLength > 0.5 * r.l && late.drop >= 0.75 * L,
  }
}
export function M02() {
  const runs = names.map((name) => [sag(name, 0.36), sag(name, 0.72)])
  const mass = [0.5, 2].map((x) => sag('Standard', 0.36, x))
  const a = runs[0][0].early?.shape,
    b = runs[2][0].early?.shape
  const delta = a && b ? Math.max(...a.map((x, i) => Math.abs(x - b[i]))) : 0
  return {
    runs,
    mass,
    delta,
    pass: runs.every(([a, b]) => a.pass && b.pass && b.late.drop > a.late.drop) && delta > 0.0005,
  }
}
function curvature(r) {
  let sum = 0
  for (let i = 1; i < r.n; i++) {
    const a = at(r, i - 1),
      b = at(r, i),
      c = at(r, i + 1),
      s = dist(a, b),
      t = dist(b, c)
    sum += Math.acos(Math.max(-1, Math.min(1, (dist(a, c) ** 2 - s * s - t * t) / (2 * s * t))))
  }
  return sum
}
export function loops(name) {
  const { r, c } = bench('turns', 96, sample(name))
  coil(r, 2.5)
  const e = experiment({ r, c })
  let before,
    after,
    motion = 0,
    end,
    angle,
    regrab,
    error
  function grip(dx, dy) {
    const a = at(r, r.n)
    c.grab(r, r.n)
    c.move([a[0] + dx, a[1] + dy, a[2]])
    return a
  }
  grip(0.04, 0.055)
  try {
    while (r.ticks < 2688) {
      if (r.ticks === 576) {
        before = curvature(r)
        after = r.x.slice()
        c.release()
      }
      if (r.ticks === 595) angle = curvature(r)
      if (r.ticks === 1920) end = grip(-0.06, 0.08)
      e.advance()
      if (after && r.ticks <= 1920) motion = Math.max(motion, drift(r, after))
    }
    regrab = dist(end, at(r, r.n))
  } catch (err) {
    error = String(err)
  }
  const q = e.report()
  return {
    name,
    ...q,
    before,
    angle,
    motion,
    regrab,
    error,
    pass:
      !error &&
      q.safe &&
      q.minLength > 0.5 * r.l &&
      motion > 0.001 &&
      angle > 0.5 * before &&
      regrab > 0.02 &&
      q.peakPairs > 0,
  }
}
export function M03() {
  const runs = names.map(loops)
  return { runs, pass: runs.every((q) => q.pass) }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [id, run] of Object.entries({ M01, M02, M03 })) {
    const q = run()
    console.log(id, q.pass)
    writeFileSync('results/' + id + '-03c.json', JSON.stringify(q, null, 2) + '\n')
  }
}
