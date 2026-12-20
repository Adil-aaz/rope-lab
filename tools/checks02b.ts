import { metrics } from '../src/physics/metrics.ts'
import { line, wrap, floor, post, box, load, demo } from '../src/physics/experiments.ts'
import { turn } from './preflight.ts'
import { type Surface } from '../src/physics/geometry.ts'
import { grids } from '../src/physics/model.ts'

const radius = 0.006
const base = { h: 1 / 1920, passes: 4 }
type Trial = ReturnType<typeof line>
function record({ r, c }: Trial) {
  const q = metrics(r)
  const depth = c.maxDepth
  // For any material point and any point in the solid: squared distance
  // along a chord >= min(endpoint distances)^2 - travel^2/4.
  const pathDepth = radius - Math.sqrt((radius - depth) ** 2 - c.maxTravel ** 2 / 4)
  return {
    depth,
    pathDepth,
    traction: c.traction,
    D: c.D,
    maxPositive: c.positive,
    count: c.count,
    retries: c.retries,
    energyRetries: c.energyRetries,
    rejectedPeak: c.rejectedPeak,
    maxExcess: c.maxExcess,
    substeps: c.substeps,
    rms: q.rms,
    valid: pathDepth <= 0.0006 && c.positive <= 1e-12 && c.D >= -1e-12 && Number.isFinite(q.total),
  }
}
export function drop(n: number) {
  const trial = line(n, floor, 0.18),
    { r, c } = trial
  let rest = 0,
    rms = 0,
    peak = 0,
    jump = 0,
    high = 0
  const initial = metrics(r).total
  let previous = initial
  for (let k = 0; k < 1920; k++) {
    c.advance(r)
    const q = metrics(r)
    peak = Math.max(peak, q.total)
    jump = Math.max(jump, q.total - previous)
    previous = q.total
    if (k >= 1536) {
      rest = Math.max(rest, c.lastDepth)
      rms = Math.max(rms, q.rms)
      for (let j = 1; j < r.x.length; j += 3) high = Math.max(high, Math.abs(r.x[j] - radius))
    }
  }
  const state = record(trial)
  return {
    n,
    initial,
    peak,
    jump,
    rest,
    rmsMax: rms,
    heightError: high,
    weight: c.load,
    final: previous,
    ...state,
    pass: state.valid && rms <= 0.005 && high <= 0.00018 && Math.abs(c.load / 0.981 - 1) <= 0.05,
  }
}
export function sliding(n: number, mu = 0.4, k = 0.3) {
  const trial = line(n, floor, radius, mu, k),
    { r, c } = trial
  const v = [],
    pos = [],
    force = []
  let work = 0
  for (const [a, ticks] of [
    [1, 384],
    [6, 384],
    [0, 1920],
  ]) {
    load(r, a)
    for (let i = 0; i < ticks; i++) {
      c.advance(r)
      for (let j = 2; j < r.x.length; j += 3) work += r.force[j] * (r.x[j] - c.history[j])
    }
    v.push(r.v[n * 1.5 + 2])
    pos.push(r.x[n * 1.5 + 2])
    force.push(c.traction)
  }
  const v1 = mu * 9.81 >= 1 ? 0 : 0.2 * (1 - k * 9.81)
  const v2 = !v1 && mu * 9.81 >= 6 ? 0 : v1 + 0.2 * (6 - k * 9.81)
  const expected = [v1, v2, Math.max(0, v2 - k * 9.81)]
  const error = Math.max(...v.map((u, i) => Math.abs(u - expected[i])))
  const state = record(trial)
  return {
    n,
    mu,
    k,
    v,
    expected,
    error,
    pos,
    force,
    work,
    finalK: metrics(r).kinetic,
    ...state,
    pass:
      state.valid &&
      error <= 0.005 &&
      Math.abs(state.depth) <= 0.00018 &&
      (!v1 ? Math.abs(pos[0]) <= 0.0015 : true) &&
      (!v2 ? Math.abs(pos[2]) <= 0.0015 : true) &&
      (v2 && mu ? pos[1] > 0 && state.D > 0 : Math.abs(state.D) <= 1e-12),
  }
}
export function winding(n: number, settle = false) {
  const trial = wrap(n),
    { r, c } = trial
  if (settle) {
    // Settle free tail transients under the prescribed load. No reset of x or v.
    r.drag = 14
    for (let i = 0; i < 1920; i++) c.advance(r)
    r.drag = 0
  }
  const d0 = c.D
  let minArc = 360,
    rms = 0,
    move = 0,
    force = 0,
    anchor = r.x.slice(),
    spread = 0
  const shape = []
  for (let i = 0; i < 1920; i++) {
    c.advance(r)
    if (i === 1535) anchor = r.x.slice()
    if (i >= 1536) {
      let lo = Infinity,
        hi = -Infinity
      for (const f of c.active) {
        const phi = (Math.atan2(f.x, f.z) * 180) / Math.PI
        lo = Math.min(lo, phi)
        hi = Math.max(hi, phi)
      }
      minArc = Math.min(minArc, hi - lo)
      force += c.load / 384
      for (let j = 0; j < r.x.length; j += 3)
        move = Math.max(
          move,
          Math.hypot(r.x[j] - anchor[j], r.x[j + 1] - anchor[j + 1], r.x[j + 2] - anchor[j + 2]),
        )
      rms = Math.max(rms, metrics(r).rms)
      spread = Math.max(spread, c.lastDepth)
    }
  }
  for (let j = 0; j <= n; j += n / 96) shape.push(...r.x.slice(3 * j, 3 * j + 3))
  const state = record(trial)
  return {
    n,
    settle,
    minArc,
    maxRMS: rms,
    move,
    force,
    shape,
    restDepth: spread,
    lossAfterPrep: c.D - d0,
    ...state,
    pass: state.valid && minArc >= 120 && move <= radius && spread <= 0.00018 && rms <= 0.005,
  }
}
export function slidePost() {
  const trial = wrap(96, 0.36),
    free = wrap(96, 0.36, 0, 0),
    { r, c } = trial
  const j = 3 * 48
  let wasMoving = false,
    held = false,
    drift = 0,
    maxSpeed = 0,
    holdX = 0,
    holdZ = 0,
    control = 0,
    travel = 0
  let work = 0
  for (let i = 0; i < 2880; i++) {
    c.advance(r)
    work -= 0.25 * (r.x[2] - c.history[2] + r.x[290] - c.history[290])
    if (i < 480) {
      free.c.advance(free.r)
      control = free.r.x[j]
      travel = r.x[j]
    }
    if (c.sliding && r.v[j] > 0.02) wasMoving = true
    if (i === 2495) {
      holdX = r.x[j]
      holdZ = r.x[j + 2]
    }
    if (i >= 2496) {
      if (wasMoving && c.stuck) held = true
      drift = Math.max(drift, Math.hypot(r.x[j] - holdX, r.x[j + 2] - holdZ))
      maxSpeed = Math.max(maxSpeed, Math.hypot(r.v[j], r.v[j + 1], r.v[j + 2]))
    }
  }
  const state = record(trial)
  return {
    n: 96,
    travel,
    control,
    held,
    drift,
    maxSpeed,
    work,
    ...state,
    pass:
      state.valid &&
      held &&
      travel > 0.012 &&
      control > travel &&
      c.D > 0 &&
      maxSpeed <= 0.005 &&
      drift <= 0.0015,
  }
}
function cap(side: number, rim = false) {
  const trial = line(96, post, side * 0.3),
    { r, c } = trial
  r.gravity = 9.81 * side
  if (rim) for (let j = 2; j < r.x.length; j += 3) r.x[j] = 0.183
  let impulse = 0,
    normal = 0,
    top = Infinity,
    peak = 0,
    jump = 0,
    sideDistance = Infinity
  const E0 = metrics(r).total
  let prev = E0
  for (let i = 0; i < 260; i++) {
    c.advance(r)
    const e = metrics(r).total
    jump = Math.max(jump, e - prev)
    prev = e
    peak = Math.max(peak, e)
    impulse += c.normalImpulse
    for (const f of c.active)
      normal = Math.max(normal, rim ? Math.min(Math.abs(f.z), Math.abs(f.y)) : side * f.y)
    top = Math.min(top, side * r.x[145])
    // Below the end cap the central point must be OUTSIDE the side.
    if (side * r.x[145] <= 0.24) sideDistance = Math.min(sideDistance, Math.hypot(r.x[144], r.x[146]))
  }
  const state = record(trial)
  return {
    side,
    rim,
    impulse,
    normal,
    top,
    sideDistance,
    E0,
    peak,
    jump,
    ...state,
    pass: state.valid && impulse > 0 && normal > 0.2 && (rim ? sideDistance >= 0.186 - 0.0006 : top > 0.24),
  }
}
function feature(corner: boolean) {
  // The closest material point lies halfway between nodes 48 and 49.
  const trial = line(96, box, 0),
    { r, c } = trial
  r.gravity = 0
  const a = 1 / Math.sqrt(corner ? 3 : 2),
    b = corner ? a : 0
  for (let i = 0; i <= r.n; i++) {
    const j = 3 * i,
      d = ((i - 48.5) * r.l) / Math.SQRT2
    r.x.set([0.27 + radius * a + d, 0.14 + radius * a - d, (corner ? 0.27 : 0) + radius * b], j)
    r.v.set([-0.3 * a, -0.3 * a, -0.3 * b], j)
  }
  c.advance(r)
  const state = record(trial)
  const normal = c.active.some((f) => f.x > 0.3 && f.y > 0.3 && (!corner || f.z > 0.3))
  return {
    corner,
    normal,
    interior: c.interior,
    load: c.load,
    ...state,
    pass: state.valid && c.interior > 0 && c.load > 0 && normal,
  }
}
export function boxTest() {
  const trial = line(96, { kind: 'box', halfX: 0.8, half: 0.14, halfZ: 0.27 }, 0.146),
    { r, c } = trial
  for (let j = 2; j < r.v.length; j += 3) r.v[j] = 0.6
  for (let i = 0; i < 960; i++) c.advance(r)
  const face = record(trial),
    faceTravel = r.x[146]
  const samples = [feature(false), feature(true)]
  const drape = line(96, box, 0.21)
  let maxLoad = 0,
    edge = false
  for (let i = 0; i < 1920; i++) {
    drape.c.advance(drape.r)
    maxLoad = Math.max(maxLoad, drape.c.load)
    if (drape.c.active.some((f) => Math.abs(f.x) > 0.1 && Math.abs(f.y) > 0.1)) edge = true
  }
  const dropState = record(drape)
  return {
    face,
    faceTravel,
    samples,
    dropState,
    maxLoad,
    edge,
    pass:
      face.valid &&
      face.rms <= 0.005 &&
      faceTravel > 0.012 &&
      face.D > 0 &&
      samples.every((a) => a.pass) &&
      edge &&
      dropState.valid &&
      maxLoad > 0,
  }
}
export function fast() {
  return ['floor', 'slab', 'post', 'miss'].map((kind) => {
    const s: Surface =
      kind === 'floor'
        ? floor
        : kind === 'slab'
          ? { kind: 'box', halfX: 0.8, half: 0.002, halfZ: 0.1 }
          : { kind: 'cylinder', radius: 0.003, half: 0.8 }
    const trial = line(96, s, 0.021),
      { r, c } = trial
    r.gravity = 0
    const axial = s.kind === 'cylinder'
    for (let i = 0; i <= r.n; i++) {
      const j = 3 * i
      if (axial) r.x.set([kind === 'miss' ? 0.0102 : 0, r.x[j], 0.021], j)
      r.v[j + (axial ? 2 : 1)] = -80
    }
    c.advance(r)
    const state = record(trial),
      end = r.x[axial ? 2 : 1]
    const expected = kind === 'floor' ? 0.006 : kind === 'slab' ? 0.008 : 0.009
    return {
      kind,
      end,
      hits: c.hits,
      impulse: c.normalImpulse,
      ...state,
      pass:
        state.valid &&
        (kind === 'miss'
          ? Math.abs(end - (0.021 - 80 * r.h)) < 1e-9 && c.hits === 0
          : end >= expected - 0.0006 && c.hits > 0 && Math.abs(c.normalImpulse - 8) < 0.00001),
    }
  })
}
export function rotation() {
  const Q = [1, 2, -2, 2, 1, 2, 2, -2, -1].map((a) => a / 3)
  return ['post', 'floor'].map((kind) => {
    const setup = () => (kind === 'post' ? wrap(96, 0.36) : line(96, floor, 0.18))
    const a = setup(),
      b = setup()
    if (kind === 'floor') {
      b.r.gravity = 0
      for (let i = 0; i <= 96; i++) {
        b.r.force[3 * i + 1] = -9.81 * b.r.m[i]
        a.r.v[3 * i + 2] = b.r.v[3 * i + 2] = 0.7
      }
    }
    turn(b.r.x)
    turn(b.r.v)
    turn(b.r.force)
    b.c.surface = { ...b.c.surface, Q }
    let diff = 0
    for (let i = 0; i < 1920; i++) {
      a.c.advance(a.r)
      b.c.advance(b.r)
      const expected = a.r.x.slice()
      turn(expected)
      for (let j = 0; j < expected.length; j += 3)
        diff = Math.max(
          diff,
          Math.hypot(
            expected[j] - b.r.x[j],
            expected[j + 1] - b.r.x[j + 1],
            expected[j + 2] - b.r.x[j + 2],
          ),
        )
    }
    const first = record(a),
      second = record(b)
    return {
      kind,
      diff,
      first,
      second,
      pass: diff <= 0.00018 && first.valid && second.valid && first.count > 0 && second.count > 0,
    }
  })
}
export function braking() {
  const trial = line(96, floor, radius),
    { r, c } = trial
  for (let j = 2; j < r.v.length; j += 3) r.v[j] = 0.7
  const q = metrics(r)
  let worst = 0
  for (let i = 0; i < 1920; i++) {
    c.advance(r)
    worst = Math.max(worst, Math.abs(metrics(r).total + c.D - q.total) / q.kinetic)
  }
  const state = record(trial)
  return {
    start: q.kinetic,
    end: metrics(r).kinetic,
    worst,
    ...state,
    pass: state.valid && worst <= 0.01 && state.rms <= 0.005 && c.D > 0,
  }
}
export function boxEnergy(n: number) {
  const trial = demo('box', n),
    { r, c } = trial
  const initial = metrics(r).total
  let peak = initial,
    last = initial,
    jump = 0
  for (let i = 0; i < 3840; i++) {
    c.advance(r)
    const q = metrics(r)
    jump = Math.max(jump, q.total - last)
    last = q.total
    peak = Math.max(peak, last)
  }
  const state = record(trial)
  return {
    n,
    initial,
    peak,
    last,
    jump,
    ...state,
    pass: state.valid && peak <= 1.01 * initial && jump <= 0.001 * initial,
  }
}
export function suite() {
  const falls = grids.map(drop),
    slides = [0, 0.2, 0.4, 0.65].map((mu, i) => sliding(96, mu, [0, 0.15, 0.3, 0.5][i]))
  const wraps = grids.map((n) => winding(n)),
    caps = [cap(1), cap(-1), cap(1, true)]
  const rest = winding(96, true)
  const drift = slidePost(),
    boxes = boxTest(),
    quick = fast(),
    turned = rotation(),
    energy = braking()
  const ref = wraps[2]
  const sensitivity = grids.map((n, i) => {
    const a = wraps[i],
      b = i ? sliding(n) : slides[2]
    const rms = Math.sqrt(a.shape.reduce((s, v, j) => s + (v - ref.shape[j]) ** 2, 0) / 97)
    const dF = Math.abs(a.force / ref.force - 1),
      dv = Math.abs(b.v[1] - slides[2].v[1])
    return {
      n,
      rms,
      dF,
      dv,
      b,
      pass: falls[i].pass && a.pass && b.pass && rms <= radius && dF <= 0.1 && dv <= 0.005,
    }
  })
  const pass = {
    T01: falls[0].pass,
    T02: slides.every((a) => a.pass),
    T03: wraps[0].pass && rest.pass && caps.every((a) => a.pass),
    T04: drift.pass,
    T05: boxes.pass,
    T06: quick.every((a) => a.pass),
    T07: turned.every((a) => a.pass),
    T08: sensitivity.every((a) => a.pass),
    T09:
      energy.pass &&
      falls.every((a) => a.peak <= 1.01 * a.initial && a.jump <= 0.001 * a.initial) &&
      caps.every((a) => a.peak <= 1.01 * a.E0 && a.jump <= 0.001 * a.E0),
  }
  const drops3D = grids.map(boxEnergy)
  pass.T09 = pass.T09 && drops3D.every((x) => x.pass)
  return {
    base,
    pass,
    falls,
    slides,
    wraps,
    caps,
    rest,
    drift,
    boxes,
    quick,
    turned,
    sensitivity,
    energy,
    drops3D,
  }
}
