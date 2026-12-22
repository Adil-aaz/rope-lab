import { line, floor } from '../src/physics/experiments.ts'
import { sceneC } from '../src/physics/selfScenes.ts'
import * as lib from '../src/physics/manipulation.ts'
import { metrics } from '../src/physics/metrics.ts'
import { Closest } from '../src/physics/pairs.ts'
import { Pair } from '../src/physics/self.ts'
import { knot, pull } from './replay03b.mjs'
const { Manipulation, at, dist } = lib
function straight(height = 0.006) {
  const { r } = line(96, floor, height)
  return { r, c: new Manipulation(r, 'hands') }
}
function speed(r) {
  let v = 0
  for (let j = 0; j < r.x.length; j += 3) v = Math.max(v, Math.hypot(r.v[j], r.v[j + 1], r.v[j + 2]))
  return v
}
function drift(r, ref) {
  let d = 0
  for (let j = 0; j < r.x.length; j += 3)
    d = Math.max(d, Math.hypot(r.x[j] - ref[j], r.x[j + 1] - ref[j + 1], r.x[j + 2] - ref[j + 2]))
  return d
}
function energy(r) {
  const { kinetic, axial, bending, potential, total } = metrics(r)
  return { kinetic, axial, bending, potential, total }
}
export function experiment({ r, c }) {
  const start = energy(r),
    initial = r.x.slice(),
    begin = performance.now()
  let last = start.total,
    positive = 0,
    negative = 0,
    numericPlus = 0,
    numericMinus = 0,
    W = 0,
    D = 0,
    peak = 0,
    maxSpeed = 0,
    maxStrain = 0,
    steps = 0
  function advance() {
    initial.set(r.x)
    c.advance(r)
    steps += c.substeps
    peak = Math.max(peak, c.count)
    const q = metrics(r)
    maxStrain = Math.max(maxStrain, q.strain)
    maxSpeed = Math.max(maxSpeed, speed(r))
    let work = c.work ?? 0
    for (let j = 0; j < r.x.length; j++) work += r.force[j] * (r.x[j] - initial[j])
    const losses = r.lost + c.slideLoss + (c.support?.D ?? 0)
    const gap = q.total - last - work,
      numeric = gap + losses - D
    last = q.total
    W += work
    D = losses
    positive += Math.max(0, gap)
    negative += Math.min(0, gap)
    numericPlus += Math.max(0, numeric)
    numericMinus += Math.min(0, numeric)
  }
  function report() {
    const end = energy(r),
      balance = end.total - start.total - W,
      closure = balance + D - numericPlus - numericMinus
    const positiveWork = Math.max(c.positive, c.support?.positive ?? 0)
    const safe =
      c.minLength > 1e-12 &&
      c.maxDepth <= 0.025 * r.mat.diameter &&
      c.maxTravel <= 0.25 * r.mat.diameter &&
      c.bound > 0 &&
      c.maxExcess <= 0.0005 * c.scale
    return {
      seconds: r.time,
      wallMs: performance.now() - begin,
      steps,
      retries: c.retries,
      maxSpeed,
      maxStrain,
      minLength: c.minLength,
      peakPairs: peak,
      depth: c.maxDepth,
      bound: c.bound,
      travel: c.maxTravel,
      excess: c.maxExcess,
      limit: 0.0005 * c.scale,
      safe,
      energy: {
        start,
        end,
        W,
        grip: c.totalWork ?? 0,
        drag: r.lost,
        self: c.slideLoss,
        selfImpulseDiagnostic: c.D,
        surface: c.support?.D ?? 0,
        positiveWork,
        balance,
        positive,
        negative,
        numericPlus,
        numericMinus,
        closure,
        pass: positiveWork <= 1e-10 && balance <= 1e-5 && Math.abs(closure) <= 1e-9,
      },
    }
  }
  return { advance, report }
}
export function drop() {
  const runs = [true, false].map((enabled) => {
    const { r, c } = straight(0.106)
    c.floorEnabled = enabled
    let dy = 0,
      dv = 0
    for (let i = 0; i < 960; i++) {
      c.advance(r)
      if (r.ticks <= 192 || !enabled)
        for (let j = 1; j < r.x.length; j += 3) {
          dy = Math.max(dy, Math.abs(r.x[j] - 0.106 + 4.905 * r.time ** 2))
          dv = Math.max(dv, Math.abs(r.v[j] + 9.81 * r.time))
        }
    }
    const err = Math.max(...r.m.map((_, i) => Math.abs(r.x[3 * i + 1] - 0.006)))
    return {
      enabled,
      y: r.x[1],
      dy,
      dv,
      finalSpeed: speed(r),
      load: c.support.load,
      pass:
        dy <= 0.002 &&
        dv <= 0.01 &&
        (enabled
          ? err <= 0.0001 && speed(r) <= 0.001 && Math.abs(c.support.load / 0.981 - 1) <= 0.01
          : !c.support.count),
    }
  })
  return { runs, pass: runs.every((a) => a.pass) }
}
export function threshold() {
  const runs = [true, false].map((on) => {
    const { r, c } = straight(),
      s = c.support
    if (!on) s.staticMu = s.kineticMu = 0
    const x = r.x.slice(),
      stages = []
    for (const ratio of [0.35, 0.45]) {
      const before = r.x[0]
      for (let j = 0; j <= r.n; j++) r.force[3 * j] = ratio * r.m[j] * 9.81
      let max = 0
      for (let i = 0; i < 480; i++) {
        c.advance(r)
        max = Math.max(max, drift(r, x))
      }
      stages.push({
        dx: r.x[0] - before,
        max,
        force: s.tangents.reduce((a, v, j) => a + (j % 3 ? 0 : v), 0) / r.h ** 2,
        stuck: s.stuck,
        sliding: s.sliding,
      })
    }
    return stages
  })
  const [[a, b], [zero]] = runs
  return {
    runs,
    pass:
      a.max <= 1e-5 &&
      Math.abs(a.force / (0.35 * 0.981) + 1) <= 0.01 &&
      b.dx > 0.02 &&
      b.force < 0 &&
      zero.dx > 0.05,
  }
}
export function kinetic() {
  const { r, c } = straight()
  for (let j = 0; j <= r.n; j++) r.v[3 * j] = 1
  const e = experiment({ r, c })
  let K = metrics(r).kinetic,
    maxGrowth = -Infinity,
    minV = 1,
    v,
    force
  for (let i = 0; i < 1152; i++) {
    e.advance()
    minV = Math.min(minV, r.v[0])
    const q = metrics(r)
    maxGrowth = Math.max(maxGrowth, q.kinetic - K)
    K = q.kinetic
    if (i === 383) {
      v = r.v[0]
      force = c.support.tangents[0] / r.h ** 2
    }
  }
  const data = e.report()
  return {
    ...data,
    v,
    force,
    minV,
    maxGrowth,
    finalSpeed: speed(r),
    pass:
      data.safe &&
      Math.abs(v - 1 + 0.3 * 9.81 * 0.2) <= 0.005 &&
      force < 0 &&
      speed(r) < 0.001 &&
      minV >= -1e-10 &&
      maxGrowth <= 1e-10 &&
      c.support.D > 0,
  }
}
function momentum(r) {
  const p = [0, 0, 0]
  for (let j = 0; j < r.v.length; j++) p[j % 3] += r.m[Math.floor(j / 3)] * r.v[j]
  return p
}
function pair() {
  const { r, c } = sceneC('parallel', 96)
  const f = new Pair()
  f.s = 0.25
  f.t = 0.7
  f.nz = 1
  r.old.set(r.x)
  r.x[6] += 0.0002
  const P = () => {
    for (let j = 0; j < r.v.length; j++) r.v[j] = (r.x[j] - r.old[j]) / r.h
    return momentum(r)
  }
  const before = P()
  const dl = f.normal(r, 2, 94, 0.0001),
    normal = dist(P(), before)
  f.tangent(r, dl, c)
  return { normal, tangent: dist(P(), before), friction: f.friction }
}
function upper(r) {
  return Array.from(r.m.keys()).filter((i) => r.x[3 * i] < 0 && r.x[3 * i + 1] > 0)
}
export function branches() {
  const { r, c } = sceneC('parallel', 96),
    ids = upper(r),
    stages = []
  let excess = 0
  for (const a of [0, 1, 16]) {
    for (const i of ids) r.force[3 * i] = a * r.m[i]
    let stick = 0,
      slip = 0
    for (let j = 0; j < (a ? 96 : 192); j++) {
      c.advance(r)
      slip += c.sliding
      stick += c.stuck
      excess = Math.max(excess, (c.traction - c.staticMu * c.load) * r.h ** 2)
    }
    stages.push({ a, stick, slip, load: c.load, finalStuck: c.stuck, finalSlip: c.sliding })
  }
  const p = pair()
  return {
    stages,
    p,
    depth: c.maxDepth,
    excess,
    pass:
      stages.every((s) => s.load > 0) &&
      stages[1].stick > 0 &&
      stages[2].slip > 0 &&
      p.friction > 0 &&
      Math.max(p.tangent, p.normal) <= 1e-10 &&
      excess <= 1e-12,
  }
}
export function slide() {
  const runs = [true, false].map((on) => {
    const { r, c } = sceneC('parallel', 96)
    r.drag = 0
    if (!on) c.staticMu = c.kineticMu = 0
    for (const i of upper(r)) {
      r.force[3 * i] = 2 * r.m[i]
      r.v[3 * i] = 0.4
    }
    const p = momentum(r),
      x = r.x.slice()
    let slip = 0,
      error = 0
    for (let j = 0; j < 96; j++) {
      c.advance(r)
      slip += c.sliding
      for (let k = 0; k < r.force.length; k++) p[k % 3] += r.h * r.force[k]
      error = Math.max(error, dist(p, momentum(r)))
    }
    let dx = 0
    for (let i = 0; i < 10; i++) dx += (r.x[3 * i] - x[3 * i] - r.x[3 * (96 - i)] + x[3 * (96 - i)]) / 10
    return { on, dx, D: c.D, slip, error }
  })
  const [a, b] = runs
  return {
    runs,
    pass: a.dx > 0 && a.dx < b.dx && a.D > 0 && a.slip > 0 && runs.every((q) => q.error <= 1e-8),
  }
}
export function many(long = false) {
  const { r, c } = sceneC('many', 96),
    e = experiment({ r, c }),
    f = new Closest()
  let missed = 0,
    checked = 0,
    min = Infinity,
    ref,
    maxDrift = 0,
    firstEmpty = null,
    lastActive = 0,
    empty = 0,
    finalGap = Infinity,
    nonlocal = Infinity,
    missingEmpty = 0
  while (r.ticks < (long ? 19200 : 960)) {
    e.advance()
    if (!long) {
      const keys = new Set(c.tree.keys)
      for (let i = 0; i < 96; i++)
        for (let j = i + 2; j < 96; j++)
          if (f.measure(r.x, i, j) <= 0.012) {
            checked++
            if (!keys.has(96 * i + j)) missed++
          }
    }
    if (r.ticks > 1920) {
      min = Math.min(min, c.count)
      if (c.count) lastActive = r.time
      else {
        empty++
        firstEmpty ??= r.time
        if (empty === 1 || empty % 192 === 0) {
          for (let i = 0; i < 96; i++)
            for (let j = i + 2; j < 96; j++) if (f.measure(r.x, i, j) < 0.012 - 1e-9) missingEmpty++
        }
      }
    }
    if (r.ticks === 17280) ref = r.x.slice()
    if (ref) maxDrift = Math.max(maxDrift, drift(r, ref))
  }
  const data = e.report()
  for (let i = 0; i < 96; i++)
    for (let j = i + 2; j < 96; j++) finalGap = Math.min(finalGap, f.measure(r.x, i, j) - 0.012)
  for (let i = 0; i < 96; i++)
    for (let j = i + 10; j < 96; j++) nonlocal = Math.min(nonlocal, f.measure(r.x, i, j) - 0.012)
  return {
    ...data,
    checked,
    missed,
    min,
    maxDrift,
    firstEmpty,
    lastActive,
    empty,
    missingEmpty,
    finalGap,
    nonlocal,
    pass:
      data.safe &&
      (long
        ? min > 0 && maxDrift <= 0.002
        : data.peakPairs >= 3 && checked > 0 && !missed && data.energy.balance <= 1e-6),
  }
}
export function tension() {
  const { r, c } = straight()
  c.anchor(r, 0, true)
  r.drag = 2
  r.force[3 * r.n] = 0.3
  const e = experiment({ r, c })
  let ref,
    maxDrift = 0,
    min = Infinity
  while (r.ticks < 115200) {
    e.advance()
    if (r.ticks === 9600) ref = r.x.slice()
    if (ref) {
      maxDrift = Math.max(maxDrift, drift(r, ref))
      min = Math.min(min, c.support.count)
    }
  }
  const data = e.report()
  return {
    ...data,
    maxDrift,
    min,
    finalSpeed: speed(r),
    pass:
      data.safe &&
      maxDrift <= 0.001 &&
      speed(r) <= 0.001 &&
      min >= 0.9 * r.n &&
      data.energy.balance <= 1e-5,
  }
}
function size(r) {
  const A = at(r, 0),
    B = at(r, r.n),
    d = dist(A, B),
    u = B.map((v, i) => (v - A[i]) / d)
  let R = 0
  for (let i = 1; i < r.n; i++) {
    const x = at(r, i).map((v, j) => v - A[j])
    const t = x.reduce((a, v, j) => a + v * u[j], 0)
    R = Math.max(R, 2 * Math.hypot(...x.map((v, j) => v - t * u[j])))
  }
  return R
}
export function tighten(n = 96, hand = false, mu = [0.4, 0.3], duration = 5, EI = 0.0001) {
  const o = knot(lib, n),
    { r, c } = o
  r.mat.EI = EI
  const e = experiment(o)
  let minAfterLoad = Infinity
  ;[c.staticMu, c.kineticMu] = mu
  let first = 0,
    last = 0,
    T0 = 0,
    T1 = 0,
    slide = 0,
    error
  const sizes = [size(r)]
  try {
    while (r.ticks < (hand ? 5760 : duration * 1920)) {
      if (hand) pull(o)
      else r.force[3 * n] = -2 * Math.min(1, r.time / 1.5, Math.max(0, (2.25 - r.time) * 4))
      e.advance()
      const T = r.mat.EA * (dist(at(r, n - 1), at(r, n)) / r.l - 1)
      if (r.ticks <= 480) {
        first += c.load / 480
        T0 += T / 480
      }
      if (r.ticks > 3360 && r.ticks <= 3840) {
        last += c.load / 480
        T1 += T / 480
      }
      if (r.ticks === 3840) slide = c.slipDistance
      if (r.time > 2.25) minAfterLoad = Math.min(minAfterLoad, c.count)
      if (!(r.ticks % 1920)) sizes.push(size(r))
    }
  } catch (err) {
    error = String(err)
  }
  const data = e.report()
  return {
    ...data,
    error,
    n,
    mu,
    EI,
    minAfterLoad,
    sizes,
    first,
    last,
    T0,
    T1,
    slide,
    finalSpeed: speed(r),
    finalPairs: c.count,
    pass:
      !error &&
      data.safe &&
      (hand
        ? data.minLength > 0.5 * r.l
        : sizes[2] <= 0.6 * sizes[0] &&
          slide > 0.001 &&
          last - first > 0.05 &&
          T1 - T0 > 0.5 &&
          sizes[5] <= 1.5 * sizes[2] &&
          Math.abs(sizes[5] - sizes[4]) <= 0.005 &&
          speed(r) <= 0.02 &&
          c.count > 0),
  }
}
