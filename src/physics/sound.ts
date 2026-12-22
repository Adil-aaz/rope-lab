import type { Rope } from './model.ts'
import type { Manipulation } from './manipulation.ts'
// One envelope per material process. Max-pool short transients before decimating.
// No reads from solver iterations. Only invoked after a successful outer step.
export const kinds = ['grab', 'wood', 'fibre', 'tension', 'tighten', 'loosen', 'impact', 'air'] as const
export type Kind = (typeof kinds)[number]
export type SoundFrame = {
  tick: number
  voices: number[][]
  tension: number
  normal: number
  slip: number
  power: number
  woodPower: number
  pairs: number
  speed: number
}
export function emptySound(): SoundFrame {
  return {
    tick: -1,
    voices: kinds.map(() => [0, 0, 0, 0, 0]),
    tension: 0,
    normal: 0,
    slip: 0,
    power: 0,
    woodPower: 0,
    pairs: 0,
    speed: 0,
  }
}
const sat = (x: number) => Math.min(1, Math.max(0, x))
export class Acoustics {
  lastT = 0
  lastTick = 0
  packet = emptySound()
  begin() {
    this.packet = emptySound()
  }
  observe(r: Rope, c: Manipulation, first: boolean, last: boolean, grabs: number) {
    const a = this.packet,
      x = r.x,
      v = r.v
    a.tick = r.ticks
    const send = (id: number, level: number, colour: number, j: number) => {
      const w = a.voices[id]
      if (level <= w[0]) return
      w[0] = sat(level)
      w[1] = sat(colour)
      w[2] = x[j]
      w[3] = x[j + 1]
      w[4] = x[j + 2]
    }
    // Check every accepted tick for newly landing mass, even for short impacts.
    const s = c.support
    if (s.load > 0.15 && s.surface.kind === 'floor') {
      let impact = 0,
        max = 0,
        where = 0
      for (const f of s.active) {
        const i = f.first,
          j = 3 * i,
          down = -c.vel[j + 1]
        if (down < 0.13 || c.history[j + 1] <= r.mat.diameter * 0.5 + 1e-7) continue
        const e = 0.5 * r.m[i] * down * down
        impact += e
        if (e > max) {
          max = e
          where = j
        }
      }
      if (impact) send(6, Math.sqrt(impact / 0.003), Math.sqrt(max / 0.001), where)
    }
    if (!first && !last && r.ticks % 8) return
    let speed = 0,
      fast = 0,
      tw = 0,
      table = 0,
      power = 0,
      self = 0,
      slip = 0,
      peak = 0,
      ten = 0,
      tPos = 0
    const gain = (c.substeps / r.h) ** 2
    for (let i = 0; i <= r.n; i++) {
      const j = i * 3
      const sp = v[j] ** 2 + v[j + 1] ** 2 + v[j + 2] ** 2
      if (sp > speed) {
        speed = sp
        fast = j
      }
      if (i < r.n) {
        const n = Math.max(0, -r.stretch[i] / (r.h * r.h))
        ten += n
        if (n > peak) {
          peak = n
          tPos = j
        }
      }
    }
    let strongest = 0
    for (const f of s.active) {
      const j = f.first * 3
      const p =
        Math.abs(s.tangents[j] * v[j] + s.tangents[j + 1] * v[j + 1] + s.tangents[j + 2] * v[j + 2]) * gain
      tw += p
      if (p > strongest) {
        strongest = p
        table = j
      }
    }
    strongest = 0
    for (const f of c.active) {
      const j = 3 * f.i,
        k = 3 * f.j
      const rel = (b: number) =>
        (1 - f.s) * v[j + b] + f.s * v[j + 3 + b] - (1 - f.t) * v[k + b] - f.t * v[k + 3 + b]
      const dx = rel(0),
        dy = rel(1),
        dz = rel(2),
        dn = dx * f.nx + dy * f.ny + dz * f.nz
      const p = Math.abs(f.tx * dx + f.ty * dy + f.tz * dz) * gain
      power += p
      slip = Math.max(slip, Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - dn * dn)))
      const score = p + 0.0001 * f.lambda * gain
      if (score > strongest) {
        strongest = score
        self = j
      }
    }
    speed = Math.sqrt(speed)
    ten /= r.n
    const tension = 0.6 * ten + 0.4 * c.force
    const slope = this.lastTick ? (tension - this.lastT) / (r.h * Math.max(1, r.ticks - this.lastTick)) : 0
    this.lastT = tension
    this.lastTick = r.ticks
    a.tension = tension
    a.normal = Math.max(a.normal, c.load)
    a.pairs = Math.max(a.pairs, c.count)
    a.power = Math.max(a.power, power)
    a.woodPower = Math.max(a.woodPower, tw)
    a.speed = Math.max(a.speed, speed)
    a.slip = Math.max(a.slip, slip)
    const moving = sat((speed - 0.009) / 0.1),
      rise = sat((slope - 0.6) / 18),
      fall = sat((-slope - 0.6) / 17)
    const rub = Math.sqrt(sat((power - 0.000012) / 0.055))
    if (speed > 0.005) {
      send(1, Math.sqrt(sat((tw - 0.000018) / 0.14)), speed, table)
      send(2, rub, slip * 2, self)
      send(3, moving * Math.sqrt(rise) * sat(tension * 1.4), tension * 0.6, tPos)
      if (c.count)
        send(
          4,
          moving * sat(c.load * 2) * sat(tension * 1.9) * sat(1.6 * rub + 0.38 * rise),
          rub + 0.2 * rise,
          self,
        )
      send(5, moving * Math.sqrt(fall) * sat(0.23 + tension + rub), slip, c.count ? self : tPos)
      send(7, (speed - 0.38) * 0.8, speed * 0.6, fast)
    }
    // Per-generation deduplication is done at commit, including Worker restarts.
    if (first && grabs)
      for (const [i, g] of [c.grip, c.right].entries())
        if (g && grabs & (1 << i)) {
          const j = 3 * Math.round(g.u)
          send(
            0,
            0.48 + 0.25 * speed + 0.16 * g.force + 0.06 * sat(s.load),
            speed * 0.4 + 0.15 * g.force,
            j,
          )
        }
  }
}
