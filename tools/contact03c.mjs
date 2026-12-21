import { sceneC, shape } from '../src/physics/selfScenes.ts'
import { Rope } from '../src/physics/model.ts'
import { SelfContact, Pair } from '../src/physics/self.ts'
import { sample } from '../src/physics/materials.ts'
import { experiment } from './checks03b.mjs'
import { dist } from '../src/physics/manipulation.ts'
import { metrics } from '../src/physics/metrics.ts'
import { Closest } from '../src/physics/pairs.ts'
import { audit } from './bundle03c.mjs'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

function momentum(r) {
  const p = [0, 0, 0]
  for (let j = 0; j < r.v.length; j++) p[j % 3] += r.m[Math.floor(j / 3)] * r.v[j]
  return p
}
export function friction(mu) {
  const { r, c } = sceneC('parallel', 96, undefined, sample('Flexible'))
  r.drag = 0
  ;[c.staticMu, c.kineticMu] = mu
  for (let i = 0; i <= r.n; i++)
    if (r.x[3 * i] < 0 && r.x[3 * i + 1] > 0) {
      r.v[3 * i] = 0.4
      r.force[3 * i] = 2 * r.m[i]
    }
  const e = experiment({ r, c }),
    x = r.x.slice(),
    p = momentum(r)
  let firstStick = null,
    firstSlip = null,
    slide = 0,
    normal = 0,
    loss = 0,
    drift = 0,
    peak = 0
  for (let tick = 0; tick < 480; tick++) {
    if (tick === 96) for (let i = 0; i <= 96; i++) r.force[3 * i] = 0
    e.advance()
    for (let j = 0; j < r.force.length; j++) p[j % 3] += r.h * r.force[j]
    drift = Math.max(drift, dist(p, momentum(r)))
    if (tick < 96) normal += c.load / 96
    if (c.stuck) firstStick ??= r.time
    if (c.sliding || (!c.staticMu && c.count && c.slipDistance > 0)) firstSlip ??= r.time
    peak = Math.max(peak, c.traction - c.staticMu * c.load)
    if (tick === 95) {
      for (let i = 0; i < 10; i++)
        slide += (r.x[3 * i] - x[3 * i] - r.x[3 * (96 - i)] + x[3 * (96 - i)]) / 10
      loss = c.slideLoss
    }
  }
  const q = e.report()
  return {
    ...q,
    mu,
    slide,
    normal,
    loss,
    drift,
    peak,
    firstStick,
    firstSlip,
    pass:
      q.safe &&
      q.minLength > 0.5 * r.l &&
      normal > 0 &&
      drift < 1e-8 &&
      peak < 1e-9 &&
      (mu[0] ? loss > 0 : !loss),
  }
}
export function local() {
  return [0.39, 0.41].map((ratio) => {
    const r = new Rope(96, 'XPBD-block', sample('Flexible')),
      c = new SelfContact(r),
      p = new Pair()
    p.nz = 1
    p.s = p.t = 0.5
    r.old.set(r.x)
    for (const i of [3, 4, 92, 93]) {
      const side = i < 10 ? 1 : -1
      r.x[i * 3 + 2] -= side * 5 * r.h * r.h
      r.x[i * 3 + 1] += side * 5 * ratio * r.h * r.h
    }
    const dl = p.normal(r, 3, 92, 10 * r.h * r.h)
    p.tangent(r, dl, c)
    return {
      ratio,
      slip: p.slip,
      forceRatio: p.friction / p.lambda,
      work: p.localWork,
      pass:
        p.slip === ratio > 0.4 &&
        p.ty <= 0 &&
        p.localWork <= 1e-10 &&
        Math.abs(p.friction / p.lambda - (ratio > 0.4 ? 0.3 : ratio)) < 1e-10,
    }
  })
}
export function triple() {
  const r = new Rope(96, 'XPBD-block', sample('Flexible')),
    c = new SelfContact(r)
  shape(r, (t) => {
    const s = Math.sign(t - 0.5),
      u = Math.abs(t - 0.5) * 2
    if (u < 0.3) return [(s * 0.225 * u) / 0.3, 0, 0]
    if (u < 0.5) {
      const a = ((u - 0.3) / 0.2) * Math.PI
      return [s * (0.225 + 0.04 * Math.sin(a)), s * 0.04 * (1 - Math.cos(a)), 0]
    }
    const x = 0.225 - (u - 0.5) * 0.74,
      f = Math.max(0, (x - 0.095) / 0.13)
    return [s * x, s * (0.013 + 0.067 * f * f * (3 - 2 * f)), 0]
  })
  r.drag = 4
  for (let i = 0; i <= 96; i++)
    if (Math.abs(r.x[3 * i]) < 0.09) r.force[3 * i + 1] = -Math.sign(r.x[3 * i + 1]) * r.m[i] * 8
  const e = experiment({ r, c })
  let both = 0,
    missed = 0
  for (let i = 0; i < 480; i++) {
    e.advance()
    if (
      c.active.some((f) => f.i < 30 && f.j >= 30 && f.j < 66) &&
      c.active.some((f) => f.i >= 30 && f.i < 66 && f.j >= 66)
    )
      both++
    if (!(r.ticks % 16)) missed += audit(r, c).missed
  }
  const q = e.report()
  return { ...q, both, missed, pass: q.safe && both > 0 && !missed && q.minLength > 0.5 * r.l }
}
export function spiral(field) {
  const { r, c } = sceneC('many', 96)
  if (!field) r.force.fill(0)
  const e = experiment({ r, c })
  let first = null,
    last = null,
    empty = null,
    nonlocal = Infinity
  const history = []
  for (let i = 0; i < 19200; i++) {
    e.advance()
    if (c.count) {
      first ??= r.time
      last = r.time
    } else if (r.ticks > 1920) empty ??= r.time
    if (!(r.ticks % 1920))
      history.push({
        time: r.time,
        bending: metrics(r).bending,
        contacts: c.count,
        span: Math.hypot(r.x[288] - r.x[0], r.x[289] - r.x[1], r.x[290] - r.x[2]),
      })
  }
  const f = new Closest()
  for (let i = 0; i < 96; i++)
    for (let j = i + 10; j < 96; j++) nonlocal = Math.min(nonlocal, f.measure(r.x, i, j) - 0.012)
  const q = e.report()
  return {
    ...q,
    field,
    first,
    last,
    empty,
    nonlocal,
    history,
    pass: q.safe && q.minLength > 0.5 * r.l && q.energy.balance <= 1e-5,
  }
}
export function M04() {
  const runs = [
      [0, 0],
      [0.2, 0.15],
      [0.4, 0.3],
      [0.65, 0.5],
    ].map(friction),
    control = local()
  return {
    runs,
    control,
    pass:
      runs.every((q, i) => q.pass && (!i || q.slide < runs[0].slide)) &&
      control.every((q) => q.pass) &&
      runs.some((q) => q.firstStick) &&
      runs.some((q) => q.firstSlip),
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [id, fn] of Object.entries({
    M04,
    triple,
    original: () => spiral(true),
    unforced: () => spiral(false),
  })) {
    const q = fn()
    console.log(id, q.pass, q.first, q.last, q.empty)
    writeFileSync('results/' + id + '-03c.json', JSON.stringify(q, null, 2) + '\n')
  }
}
