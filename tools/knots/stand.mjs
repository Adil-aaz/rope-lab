import { bench } from '../../src/physics/manipulation.ts'
import { workshopMaterial } from '../../src/physics/materials.ts'
import { openBend } from '../../src/lessons/start.ts'
import { actions, controls } from '../../src/physics/session.ts'
import { capture } from '../../src/physics/replay.ts'
export const mm = (x) => Array.from(x, (v) => Math.round(v * 1000))
export function simulate(plan, opt = {}) {
  const { r, c } = bench(opt.bundle ? 'bundle' : 'dual', 96, workshopMaterial())
  if (!opt.bundle) openBend(r, opt.arc)
  const { angle = 0, mirror = 1, dx = 0, dz = 0 } = opt
  const tr = (x, y, z) => [
    dx + mirror * x * Math.cos(angle) - z * Math.sin(angle),
    y,
    dz + mirror * x * Math.sin(angle) + z * Math.cos(angle),
  ]
  for (let i = 0; i <= r.n; i++) {
    const [x, y, z] = r.x.slice(3 * i, 3 * i + 3)
    r.x.set(
      tr(1000 * x, 1000 * y, 1000 * z).map((a) => a / 1000),
      3 * i,
    )
  }
  const log = { initial: capture(r, c, c.mode), events: [], end: 0 }
  let previous
  const stages = [],
    trace = []
  const advance = (count) => {
    for (let j = 0; j < count; j++) {
      c.advance(r)
      if (opt.step) opt.step(r, c)
      if (opt.save && !(r.ticks % opt.save)) trace.push([r.ticks, mm(r.x)])
    }
  }
  for (const [time, side, ...p] of plan) {
    const h = side === 'L' ? 'Left' : 'Right'
    if (side === 'X') {
      c.release('Left')
      c.release('Right')
    } else if (side === '-') {
    } else if (p.length === 0) c.release(h)
    else if (p.length === 1) {
      if (!c.grab(r, p[0], h)) throw Error('grip')
    } else
      c.move(
        tr(...p).map((a) => a / 1000),
        h,
      )
    const input = controls(r, c, null, c.generation.Left)
    log.events.push({ tick: r.ticks, input, actions: actions(previous, input) })
    previous = input
    advance(time)
    if (opt.debug) opt.debug(r, c)
    stages.push({ tick: r.ticks, x: r.x.slice(), pairs: c.count, force: c.force })
  }
  log.end = r.ticks
  return { r, c, log, stages, trace }
}
export function diagram(x, d = [0.055, 1, 0.04]) {
  const p = [],
    o = [],
    ev = []
  for (let j = 0; j < x.length; j += 3)
    p.push([x[j] - x[j + 1] * d[0], x[j + 2] - x[j + 1] * d[2], x[j + 1]])
  for (let i = 0; i < p.length - 1; i++)
    for (let j = i + 2; j < p.length - 1; j++) {
      const a = p[i],
        b = p[i + 1],
        c = p[j],
        e = p[j + 1],
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        ex = e[0] - c[0],
        ey = e[1] - c[1],
        u = c[0] - a[0],
        v = c[1] - a[1]
      const det = dx * ey - dy * ex
      if (!det) continue
      const t = (u * ey - v * ex) / det,
        s = (u * dy - v * dx) / det
      if (t < 0 || s < 0 || t >= 1 || s >= 1) continue
      const sign = Math.sign(a[2] + t * (b[2] - a[2]) - c[2] - s * (e[2] - c[2]))
      o.push({ i: i + t, j: j + s, sign: sign * Math.sign(det) })
      ev.push([i + t, sign * o.length], [j + s, -sign * o.length])
    }
  const seq = ev.sort((a, b) => a[0] - b[0]).map((s) => s[1])
  return { seq, signs: o.map((a) => a.sign), pairs: o.map((a) => [a.i | 0, a.j | 0]) }
}
