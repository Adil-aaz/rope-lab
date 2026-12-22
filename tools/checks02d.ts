import { at, bench, dist, type Bench, type XYZ } from '../src/physics/manipulation.ts'
import { metrics } from '../src/physics/metrics.ts'
import type { Rope } from '../src/physics/model.ts'
import { Closest } from '../src/physics/pairs.ts'

const vec = (a: ArrayLike<number>, i: number): XYZ => [a[i], a[i + 1], a[i + 2]]
function peak(a: ArrayLike<number>, b: ArrayLike<number>) {
  let d = 0
  for (let i = 0; i < a.length; i += 3) d = Math.max(d, dist(vec(a, i), vec(b, i)))
  return d
}
function audit(mode: Bench, friction = true) {
  const { r, c } = bench(mode)
  if (!friction) c.staticMu = c.kineticMu = c.support.staticMu = c.support.kineticMu = 0
  const start = metrics(r).total
  let speedJump = 0,
    growth = 0,
    stick = 0,
    slide = 0,
    hits = 0,
    minFloor = Infinity
  const v = r.v.slice()
  const f = new Closest()
  let missed = 0,
    checked = 0,
    overlaps = 0
  let jumpAt = { tick: 0, node: 0, contact: false, held: false, before: [0, 0, 0], after: [0, 0, 0] }
  function tick() {
    v.set(r.v)
    c.advance(r)
    for (let k = 0; k < v.length; k += 3) {
      const before = vec(v, k),
        after = vec(r.v, k),
        jump = dist(before, after)
      if (jump > speedJump) {
        speedJump = jump
        jumpAt = {
          tick: r.ticks,
          node: k / 3,
          contact: c.support.active.some((a) => a.first === k / 3),
          held: !!c.grip,
          before,
          after,
        }
      }
    }
    // Independent enumeration of all non-neighbor pairs on the primary
    // grid. Only the distance routine is shared with the BVH query.
    const candidates = new Set(c.tree.keys)
    for (let i = 0; i < r.n; i++)
      for (let j = i + 2; j < r.n; j++) {
        checked++
        if (f.measure(r.x, i, j) < r.mat.diameter - 1e-12) {
          overlaps++
          if (!candidates.has(i * r.n + j)) missed++
        }
      }
    growth = Math.max(growth, metrics(r).total - start - c.totalWork)
    if (c.hits) hits++
    if (c.support.stuck || c.stuck) stick++
    if (c.support.sliding || c.sliding) slide++
    minFloor = Math.min(minFloor, c.support.queries.minimum(c.support.surface, r.x))
  }
  function run(n: number, goal?: XYZ) {
    if (goal) c.move(goal)
    for (let k = 0; k < n; k++) tick()
  }
  function summary() {
    const {
      peakStrain,
      peakSpeed,
      selfDepth,
      solidDepth,
      bound,
      maxTravel,
      maxExcess,
      totalWork,
      simultaneous,
      retries,
    } = c
    const valid =
      missed === 0 &&
      peakStrain <= 0.08 &&
      peakSpeed <= 6 &&
      selfDepth <= 0.0003 &&
      solidDepth <= 0.0003 &&
      bound >= 0.0111 &&
      maxTravel <= 0.003 &&
      minFloor >= 0.0057
    return {
      ticks: r.ticks,
      jumpAt,
      checked,
      overlaps,
      missed,
      valid,
      peakStrain,
      peakSpeed,
      speedJump,
      maxTravel,
      selfDepth,
      solidDepth,
      bound,
      minFloor,
      maxExcess,
      totalWork,
      growth,
      simultaneous,
      retries,
      hits,
      stick,
      slide,
      selfLoss: c.D,
      solidLoss: c.support.D,
    }
  }
  return { r, c, tick, run, summary }
}

// Build a triangulated membrane from the current eye. Material points
// 9 and 56 straddle the crossover. Include the short closing chord.
function aperture(r: Rope) {
  const ring: XYZ[] = []
  const center: XYZ = [0, 0, 0]
  for (let i = 9; i <= 56; i++) {
    const p = at(r, (i * r.n) / 96)
    ring.push(p)
    for (let k = 0; k < 3; k++) center[k] += p[k] / 48
  }
  function sample(p: XYZ) {
    let height = NaN,
      clearance = Infinity,
      inside = false
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j],
        b = ring[(j + 1) % ring.length]
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        x = p[0] - a[0],
        y = p[1] - a[1]
      const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy)))
      clearance = Math.min(clearance, Math.hypot(x - t * dx, y - t * dy))
      if (a[1] > p[1] !== b[1] > p[1] && x < (dx * y) / dy) inside = !inside
      const u = center[0] - a[0],
        v = center[1] - a[1],
        det = dx * v - dy * u
      if (Math.abs(det) < 1e-15) continue
      const s = (x * v - y * u) / det,
        f = (dx * y - dy * x) / det
      if (s >= -1e-10 && f >= -1e-10 && s + f <= 1 + 1e-10)
        height = p[2] - (a[2] + s * (b[2] - a[2]) + f * (center[2] - a[2]))
    }
    return { height, clearance, inside: inside && Number.isFinite(height) }
  }
  return sample
}
export function studyD() {
  const end = audit('hands'),
    { r, c } = end,
    x0 = r.x.slice(),
    v0 = r.v.slice()
  c.grab(r, 96)
  c.move([0.29, 0.37, 0.02])
  const dx = peak(x0, r.x),
    dv = peak(v0, r.v)
  end.tick()
  const first = peak(x0, r.x)
  const D01 = { dx, dv, first, pass: dx === 0 && dv === 0 && first <= 0.003 }
  end.run(400)
  const tip = at(r, 96),
    rise = tip[1] - x0[289],
    depth = Math.abs(tip[2] - x0[290]),
    neighbor = dist(at(r, 90), at(r, 90, x0))
  const D02 = { rise, depth, neighbor, pass: rise >= 0.1 && depth >= 0.03 && neighbor >= 0.02 }
  const before = r.v.slice(),
    old = r.x.slice(),
    energy = metrics(r).total
  c.release()
  const speed = Math.hypot(...at(r, 96, before)),
    dxRelease = peak(r.x, old),
    dvRelease = peak(r.v, before),
    jump = Math.abs(metrics(r).total - energy)
  end.tick()
  const along = at(r, 96).reduce((s, q, k) => s + ((q - tip[k]) * before[288 + k]) / speed, 0)
  const D04 = {
    speed,
    dxRelease,
    dvRelease,
    jump,
    along,
    pass: speed >= 0.05 && !dxRelease && !dvRelease && jump <= 1e-12 && along > 0,
  }
  let rest = 0,
    rebound = 0
  for (let i = 0; i < 2400; i++) {
    end.tick()
    const m = metrics(r)
    if (i >= 2208) rest = Math.max(rest, m.rms)
    rebound = Math.max(rebound, m.total - energy)
  }
  const D10 = { seconds: 1.25, rest, rebound, pass: rest <= 0.02 && rebound <= 0.001 }
  const mid = audit('hands'),
    ref = mid.r.x.slice()
  mid.c.grab(mid.r, 48.5)
  mid.run(600, [0, 0.19, -0.12])
  const [left, middle, right] = [44.5, 48.5, 52.5].map((i) => dist(at(mid.r, i), at(mid.r, i, ref)))
  const D03 = { left, middle, right, pass: middle >= 0.1 && left >= 0.02 && right >= 0.02 }
  const anchors = audit('hands'),
    a = anchors.r
  for (const i of [0, 96]) anchors.c.anchor(a, i, true)
  anchors.c.grab(a, 48)
  anchors.run(640, [0, 0.16, -0.08])
  const drift = Math.max(...[0, 96].map((i) => dist(at(a, i), at(a, i, ref)))),
    lift = dist(at(a, 48), at(a, 48, ref))
  const D05 = { drift, lift, pass: drift <= 1e-10 && lift >= 0.03 }
  const lock = audit('hands'),
    l = lock.r
  lock.c.grab(l, 96)
  lock.run(640, [0.42, 0.25, 0.04])
  const raised = at(l, 96)
  lock.c.anchor(l, 96, true)
  lock.run(192)
  const held = dist(raised, at(l, 96))
  lock.c.anchor(l, 96, false)
  lock.run(480)
  const fall = dist(raised, at(l, 96)),
    mass = l.m[96] * l.w[96]
  const D06 = { held, fall, mass, pass: held <= 1e-10 && fall >= 0.02 && Math.abs(mass - 1) < 1e-12 }
  const thread = audit('thread'),
    t = thread.r
  thread.c.grab(t, 96)
  // Test inputs only. No access to the trajectory from the browser build.
  thread.run(480, [0.45, 0.115, 0.115])
  thread.run(960, [0, 0.252, 0.113])
  const front = aperture(t)(at(t, 96))
  let prev = front,
    cross = 0,
    when = 0
  thread.c.move([0, 0.252, -0.12])
  for (let i = 0; i < 560; i++) {
    thread.tick()
    const next = aperture(t)(at(t, 96))
    if (prev.inside && next.inside && prev.height > 0 && next.height <= 0) {
      cross = Math.min(prev.clearance, next.clearance)
      when = t.time
    }
    prev = next
  }
  const sample = aperture(t)
  let tail = 0
  for (let i = 60; i < 96; i++) {
    const p = sample(at(t, i)),
      q = sample(at(t, i + 1))
    if (p.inside && q.inside && p.height * q.height <= 0) {
      // Locate the actual intersection on the edge. Its two vertices can
      // be up to one segment away from the membrane.
      let lo = i,
        hi = i + 1
      for (let k = 0; k < 32; k++) {
        const u = (lo + hi) / 2
        if (sample(at(t, u)).height * p.height > 0) lo = u
        else hi = u
      }
      const hit = sample(at(t, (lo + hi) / 2))
      if (hit.inside && Math.abs(hit.height) < 1e-9) tail = Math.max(tail, hit.clearance)
    }
  }
  const D07 = {
    front,
    back: prev,
    cross,
    when,
    tail,
    pass:
      front.inside &&
      front.height >= 0.02 &&
      prev.inside &&
      prev.height <= -0.02 &&
      cross > 0.012 &&
      tail > 0.012 &&
      thread.summary().hits > 0,
  }
  const table = audit('table'),
    smooth = audit('table', false)
  for (const o of [table, smooth]) {
    o.c.grab(o.r, 46)
    o.run(540, [0.1, 0.22, 0.08])
  }
  const { simultaneous, stick, slide, solidLoss, selfLoss } = table.summary()
  const control = smooth.c.D + smooth.c.support.D
  const D08 = {
    simultaneous,
    stick,
    slide,
    solidLoss,
    selfLoss,
    control,
    pass: simultaneous > 0 && stick > 0 && slide > 0 && solidLoss > 0 && selfLoss > 0 && control === 0,
  }
  const runs = {
    end: end.summary(),
    middle: mid.summary(),
    anchors: anchors.summary(),
    lock: lock.summary(),
    thread: thread.summary(),
    table: table.summary(),
    smooth: smooth.summary(),
  }
  const list = Object.values(runs)
  const spike = Math.max(...list.map((o) => o.maxExcess)),
    growth = Math.max(...list.map((o) => o.growth))
  const D09 = { spike, growth, pass: spike <= 0.0001 && growth <= 0.001 }
  const tests = { D01, D02, D03, D04, D05, D06, D07, D08, D09, D10 }
  const pass = Object.values(tests).every((o) => o.pass) && list.every((o) => o.valid)
  return { n: r.n, tests, runs, pass }
}
