import { grids, Rope } from '../src/physics/model.ts'
import { Closest, Pairs } from '../src/physics/pairs.ts'
import { Pair, SelfContact } from '../src/physics/self.ts'
import { sceneC, type SelfScene } from '../src/physics/selfScenes.ts'
import { metrics } from '../src/physics/metrics.ts'

function momentum(r: Rope) {
  const p = [0, 0, 0]
  for (let i = 0; i < r.x.length; i++) p[i % 3] += r.m[Math.floor(i / 3)] * r.v[i]
  return p
}
function deviation(a: ArrayLike<number>, b: ArrayLike<number>) {
  let d = 0
  for (let j = 0; j < a.length; j += 3)
    d = Math.max(d, Math.hypot(a[j] - b[j], a[j + 1] - b[j + 1], a[j + 2] - b[j + 2]))
  return d
}
function rotate(a: Float64Array) {
  for (let j = 0; j < a.length; j += 3) {
    const x = a[j],
      y = a[j + 1],
      z = a[j + 2]
    a[j] = (x + 2 * y + 2 * z) / 3
    a[j + 1] = (2 * x + y - 2 * z) / 3
    a[j + 2] = (-2 * x + 2 * y - z) / 3
  }
  return a
}
function safe(c: SelfContact) {
  const { maxDepth, bound, maxTravel, positive, retries } = c
  return {
    maxDepth,
    bound,
    maxTravel,
    positive,
    retries,
    safe: maxDepth <= 0.0003 && bound >= 0.0111 && positive <= 1e-12,
  }
}
function crossing(n: number) {
  const { r, c } = sceneC('cross', n, 0),
    start = r.x.slice()
  r.old.set(r.x)
  const before = c.depth(r)
  c.repair(r)
  r.old.set(r.x)
  const after = c.depth(r),
    move = deviation(start, r.x),
    { kinetic, strain } = metrics(r)
  c.advance(r)
  return {
    before,
    after,
    move,
    kinetic,
    strain,
    ...safe(c),
    pass: before > 0.011999 && after <= 0.00018 && move <= 0.012 && !kinetic && safe(c).safe,
  }
}
// Isolate one pair to test endpoint mass and work independent of bending,
// stretch and integration. Both sides have nonzero inverse mass.
function endpoint(n: number) {
  const r = new Rope(n, 'XPBD-block'),
    c = new SelfContact(r),
    f = new Pair(),
    j = n / 2
  r.x.set([-0.5 * r.l, 0, 0, 0.5 * r.l, 0, 0], 3 * j)
  r.x.set([0, 0, 0.012, 0, r.l, 0.012])
  r.old.set(r.x)
  r.v[2] = -0.5
  r.v[0] = 0.35
  r.v[j * 3 + 2] = r.v[j * 3 + 5] = 0.2
  r.v[j * 3] = r.v[j * 3 + 3] = 0.35
  r.v[1] = 0.25
  const p = momentum(r),
    K = metrics(r).kinetic
  // Only advance the incident endpoint toward the target. Relative
  // tangential motion is away from the interior of the incident edge.
  for (let k = 0; k < r.x.length; k++) r.x[k] += r.h * r.v[k]
  const gap = 0.012 - f.measure(r.x, 0, j)
  const dl = f.normal(r, 0, j, gap)
  const left = r.x[2] - (r.old[2] - 0.5 * r.h),
    right = 0.2 * r.h - r.x[3 * j + 2]
  const normalLoss = (r.h * (0.7 * f.nz - 0.25 * f.ny) * dl - 0.5 * f.W * dl ** 2) / r.h ** 2
  f.tangent(r, dl, c)
  for (let k = 0; k < r.v.length; k++) r.v[k] = (r.x[k] - r.old[k]) / r.h
  const drift = deviation(momentum(r), p),
    balance = Math.abs(K - metrics(r).kinetic - normalLoss - c.D)
  return {
    s: f.s,
    t: f.t,
    left,
    right,
    drift,
    balance,
    D: c.D,
    positive: c.positive,
    pass: f.s === 0 && Math.abs(f.t - 0.5) <= 1e-5 && left > 0 && right > 0 && drift <= 1e-10,
  }
}
// Repeat the load change on the complete hairpin with freely moving
// material points on opposite arms, including stretch and bend.
function arms(n: number) {
  const { r, c } = sceneC('parallel', n)
  const a = (3 * n) / 8,
    b = 3 * n - a,
    initial = r.x[a] - r.x[b]
  let drift = 0
  for (let i = 0; i < 384; i++) {
    for (let j = 0; j <= n; j++) r.force[3 * j] = -(i < 192 ? 0.2 : 0.6) * r.force[3 * j + 1]
    c.advance(r)
    if (i < 192) drift = Math.max(drift, Math.abs(r.x[a] - r.x[b] - initial))
  }
  const speed = r.v[a] - r.v[b],
    ratio = c.traction / c.load
  return {
    drift,
    speed,
    ratio,
    ...safe(c),
    pass: safe(c).safe && drift <= 0.0001 && speed > 0.01 && Math.abs(ratio / 0.3 - 1) <= 0.01,
  }
}
// Constant material weights in a local flat contact patch. Normal
// acceleration ±5, opposing tangential accelerations ±1 then ±3.
function threshold(n: number) {
  const r = new Rope(n, 'XPBD-block'),
    c = new SelfContact(r),
    f = new Pair()
  f.s = f.t = 0.5
  f.nz = 1
  const a = 2,
    b = n - 3
  let drift = 0,
    speed = 0,
    ratio = 0,
    slip = 0
  for (let i = 0; i < 384; i++) {
    r.old.set(r.x)
    for (const k of [a, a + 1, b, b + 1]) {
      const side = k < b ? 1 : -1
      r.x[3 * k + 2] -= side * 5 * r.h ** 2
      r.x[3 * k + 1] += r.h * (r.v[3 * k + 1] + side * (i < 192 ? 1 : 3) * r.h)
    }
    f.friction = f.lambda = 0
    f.slip = false
    const dl = f.normal(r, a, b, 10 * r.h ** 2)
    f.tangent(r, dl, c)
    for (const k of [a, a + 1, b, b + 1]) r.v[3 * k + 1] = (r.x[3 * k + 1] - r.old[3 * k + 1]) / r.h
    if (i < 192) drift = Math.max(drift, Math.abs(r.x[3 * a + 1] - r.x[3 * b + 1]))
    else {
      ratio = f.friction / dl
      if (f.slip) slip++
    }
    speed = r.v[3 * a + 1] - r.v[3 * b + 1]
  }
  const full = arms(n)
  return {
    full,
    drift,
    speed,
    ratio,
    slip,
    positive: c.positive,
    pass:
      drift <= 0.0001 &&
      speed > 0.01 &&
      full.pass &&
      slip === 192 &&
      Math.abs(ratio / 0.3 - 1) <= 0.01 &&
      c.positive <= 1e-12,
  }
}
function impact(n: number, A: number, B: number, T: number) {
  const { r, c } = sceneC('cross', n, 0.024)
  r.pin(0, false)
  r.pin(n, false)
  r.drag = 0
  r.force.fill(0)
  for (let i = 0; i <= n; i++) {
    const u = Math.min(1, Math.max(-1, (i / n - 0.5) * 4))
    r.v[3 * i + 2] = u * (u < 0 ? A : B)
    r.v[3 * i] = T * u
  }
  const initial = momentum(r)
  c.advance(r)
  let min = Infinity,
    order = 0
  const f = new Closest()
  for (let i = 0; i < n / 4; i++)
    for (let j = (3 * n) / 4; j < n; j++)
      if (f.measure(r.x, i, j) < min) {
        min = f.d
        order = f.nz
      }
  const hit = A + B > 0,
    drift = deviation(momentum(r), initial)
  return {
    A,
    B,
    T,
    min,
    order,
    drift,
    steps: c.substeps,
    impulse: c.normalImpulse,
    ...safe(c),
    pass:
      safe(c).safe &&
      order > 0 &&
      (hit ? c.normalImpulse > 0 && (A + B) * r.h > 0.024 : c.normalImpulse === 0),
  }
}
function separate(r: Rope, c: SelfContact) {
  const chosen: number[][] = []
  for (const f of c.active) {
    const p = [0, 1, 2].map((k) => r.x[3 * f.i + k] * (1 - f.s) + r.x[3 * f.i + k + 3] * f.s)
    if (chosen.every((q) => deviation(p, q) >= 0.024)) chosen.push(p)
  }
  return chosen.length
}
function trial(name: SelfScene, n: number, ticks: number, free = false) {
  const { r, c } = sceneC(name, n),
    old = r.x.slice(),
    p = momentum(r),
    E = metrics(r).total
  if (free) r.force.fill(0)
  const check = n === 96 && !free && ['cross', 'slide', 'loop'].includes(name) ? sceneC(name, n) : null
  if (check) for (const a of [check.r.x, check.r.v, check.r.force]) rotate(a)
  const ref = name === 'slide' && !free ? sceneC(name, n) : null
  if (ref) ref.c.staticMu = ref.c.kineticMu = 0
  let peak = 0,
    drift = 0,
    window = 0,
    winDepth = 0,
    multiple = 0,
    contacts = 0,
    rot = 0,
    rotHits = 0,
    first = 0,
    peakRows = 0
  let gap = Infinity
  const f = new Closest()
  for (let i = 0; i < n / 4; i++)
    for (let j = (3 * n) / 4; j < n; j++) gap = Math.min(gap, f.measure(r.x, i, j) - 0.012)
  for (let k = 1; k <= ticks; k++) {
    c.advance(r)
    if (c.hits) {
      contacts++
      if (!first) first = k
    }
    if (k > ticks - 96) {
      if (c.hits) window++
      winDepth = Math.max(winDepth, c.lastDepth)
    }
    if (check) {
      check.c.advance(check.r)
      if (check.c.hits) rotHits++
      rot = Math.max(rot, deviation(rotate(r.x.slice()), check.r.x))
    }
    if (ref) ref.c.advance(ref.r)
    if (free) {
      peak = Math.max(peak, metrics(r).total / E - 1)
      drift = Math.max(drift, deviation(momentum(r), p))
    }
    if (name === 'many') multiple = Math.max(multiple, separate(r, c))
    peakRows = Math.max(peakRows, c.count)
  }
  const shape = Array.from(r.x).filter((_, i) => Math.floor(i / 3) % (n / 96) === 0)
  const displacement = (a: Rope) => a.x[0] - old[0] - a.x[3 * n] + old[3 * n]
  const common = { ...safe(c), ticks, contacts, peakRows, D: c.D, first, spike: c.maxExcess / c.scale }
  const rotation = check
    ? {
        name,
        rot,
        contacts,
        rotHits,
        ...safe(check.c),
        pass: rot <= 0.00018 && contacts > 0 && rotHits > 0 && safe(check.c).safe,
      }
    : null
  const ok = common.safe && contacts > 0
  const data = free
    ? {
        ...common,
        E,
        final: metrics(r).total,
        peak,
        drift,
        pass: ok && peak <= 0.01 && drift <= 1e-8 && c.D > 0,
      }
    : ref
      ? {
          ...common,
          travel: displacement(r),
          control: displacement(ref.r),
          controlD: ref.c.D,
          controlGuard: safe(ref.c),
          pass:
            ok &&
            displacement(r) > 0.006 &&
            displacement(r) < displacement(ref.r) &&
            c.D > 0 &&
            ref.c.D === 0 &&
            safe(ref.c).safe,
        }
      : name === 'parallel'
        ? { ...common, window, winDepth, pass: ok && window >= 0.9 * 96 && winDepth <= 0.00018 }
        : name === 'loop'
          ? {
              ...common,
              window,
              gap,
              pass: ok && window >= 0.8 * 96 && gap >= 0.006 && common.spike <= 0.001,
            }
          : name === 'many'
            ? { ...common, multiple, pass: ok && multiple >= 3 }
            : { ...common, pass: ok }
  return { data, rotation, shape, travel: displacement(r) }
}
function oracle() {
  let seed = 50203
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32
  let missing = 0,
    extra = 0,
    duplicate = 0,
    expected = 0,
    local = 0
  const scenes = 160,
    d = 0.012
  for (let trial = 0; trial < scenes; trial++) {
    const n = 5 + (trial % 32),
      l = [0.015, 0.0075, 0.00375][trial % 3],
      tree = new Pairs(n, l, d)
    const old = Float64Array.from({ length: 3 * (n + 1) }, () => rand() * 0.24 - 0.12)
    const x = old.map((v) => v + (rand() - 0.5) * (trial % 2 ? 0.1 : 0))
    const keys = tree.find(old, x, d),
      set = new Set(keys)
    duplicate += keys.length - set.size
    const range = (i: number, k: number) => {
      const j = 3 * i + k,
        a = [old[j], old[j + 3], x[j], x[j + 3]]
      return [Math.min(...a) - 0.006, Math.max(...a) + 0.006]
    }
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        if ((j - i - 1) * l < d) {
          local++
          continue
        }
        if (
          [0, 1, 2].every((k) => {
            const a = range(i, k),
              b = range(j, k)
            return a[0] <= b[1] && b[0] <= a[1]
          })
        ) {
          expected++
          if (!set.delete(i * n + j)) missing++
        }
      }
    extra += set.size
  }
  return {
    seed: 50203,
    scenes,
    expected,
    missing,
    extra,
    duplicate,
    local,
    pass: missing + extra + duplicate === 0 && expected > 0,
  }
}
export function studyC() {
  const rows = grids.map((n) => {
    const T01 = crossing(n),
      par = trial('parallel', n, 384),
      T03 = endpoint(n),
      slide = trial('slide', n, 48),
      T05 = threshold(n)
    const cases = [
      [80, 0, 0],
      [40, 40, 0],
      [50, 30, 12],
      [0, 0, 80],
    ].map(([a, b, t]) => impact(n, a, b, t))
    const loop = trial('loop', n, 384),
      many = trial('many', n, 192),
      energy = trial('slide', n, 48, true).data
    const T09 = {
      ...energy,
      balance: T03.balance,
      pass: energy.pass && T03.balance <= 1e-12 && T03.positive <= 1e-12 && T03.D > 0,
    }
    const tests = {
      T01,
      T02: par.data,
      T03,
      T04: slide.data,
      T05,
      T06: { cases, pass: cases.every((t) => t.pass) },
      T07: loop.data,
      T08: many.data,
      T09,
    }
    return { n, tests, par, loop, slide }
  })
  const ref = rows[2]
  const sensitivity = rows.map(({ n, tests, par, loop, slide }) => {
    const rms = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0) / 97)
    const parallel = rms(par.shape, ref.par.shape),
      eye = rms(loop.shape, ref.loop.shape),
      variation = Math.abs(slide.travel / ref.slide.travel - 1)
    return {
      n,
      parallel,
      eye,
      variation,
      pass:
        parallel <= 0.012 && eye <= 0.012 && variation <= 0.2 && Object.values(tests).every((x) => x.pass),
    }
  })
  const rotation = [trial('cross', 96, 384), rows[0].loop, rows[0].slide].map((t) => t.rotation!)
  return {
    runs: rows.map(({ n, tests }) => ({ n, tests })),
    T10: { sensitivity, pass: sensitivity.every((x) => x.pass) },
    T11: { rotation, pass: rotation.every((x) => x.pass) },
    T12: oracle(),
  }
}
