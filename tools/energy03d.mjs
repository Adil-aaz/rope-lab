import { revision } from './revision03d.mjs'
import { writeFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

// Instrument a temporary copy, not the timed production kernels.
export async function stand(passes) {
  return revision('energy' + passes, (file, s) => {
    if (file !== 'model.ts') return s
    assert.ok(
      s.includes('passes = 4') && s.includes('blockLengths(r)') && s.includes('contacts.bending(r, p)'),
    )
    return s
      .replace('passes = 4', 'passes = ' + passes)
      .replace('old.set(x)', "r.audit('before'); old.set(x)")
      .replace('blockLengths(r)', "{r.audit('start'); blockLengths(r); r.audit('length')}")
      .replace('contacts.bending(r, p)', "{contacts.bending(r,p);r.audit('bend')}")
  })
}
function setup(lib, id) {
  const mat = lib.sample('Flexible')
  if (id === 'E08') return lib.bench('tension', 96, mat)
  if (id === 'E05' || id === 'E06') {
    const o = lib.sceneC('parallel', 96, undefined, mat)
    o.r.drag = 0
    if (id === 'E05') o.c.staticMu = o.c.kineticMu = 0
    else for (let j = 0; j < o.r.x.length; j += 3) if (o.r.x[j] < 0 && o.r.x[j + 1] > 0) o.r.v[j] = 0.4
    return o
  }
  const r = new lib.Rope(96, 'XPBD-block', mat),
    c = new lib.Manipulation(r, 'hands')
  c.floorEnabled = id === 'E04'
  if (c.floorEnabled) {
    r.gravity = 9.81
    c.support.staticMu = c.support.kineticMu = 0
  }
  for (let i = 0; i <= r.n; i++) {
    const j = i * 3
    if (id === 'E01') r.v[j] = 0.2
    if (id === 'E02') r.x[j] *= 1.01
    if (id === 'E03' && i) {
      const a = (i - 0.5) / r.n
      r.x[j] = r.x[j - 3] + r.l * Math.cos(a)
      r.x[j + 1] = r.x[j - 2] + r.l * Math.sin(a)
    }
    if (id === 'E04') r.x[j + 1] = 0.02
  }
  if (id === 'E07') {
    c.anchor(r, 0, true)
    c.grab(r, 96)
    c.move([mat.length, 0.05, 0])
  }
  return { r, c }
}
// For u = (x_new - x_old)/h before drag,
// ΔK = M(u-v)·u - ||u-v||_M²/2.
// All position corrections are tested against the SAME final displacement.
export function energy(lib, id, frequency = 1920, trial) {
  const { r, c } = trial?.scene ?? setup(lib, id)
  r.h = 1 / frequency
  const start = lib.metrics(r),
    sum = {},
    positive = {},
    negative = {}
  let pending = [],
    accepted = 0,
    prior,
    drag,
    vel,
    loss,
    impulse,
    work
  const dx = r.x.slice(),
    ax = dx.slice(),
    bend = dx.slice(),
    tmp = dx.slice()
  const begin = c.beginAttempt?.bind(c)
  c.beginAttempt = () => {
    begin?.()
    pending = []
  }
  const finish = c.finish.bind(c)
  r.audit = (stage) => {
    if (stage === 'before') {
      ax.fill(0)
      bend.fill(0)
      prior = lib.metrics(r)
      vel = r.v.slice()
      drag = r.lost
      loss = c.slideLoss
      impulse = c.D
      work = c.work ?? 0
    } else if (stage !== 'start') {
      const q = stage === 'length' ? ax : bend
      for (let j = 0; j < q.length; j++) q[j] += r.x[j] - tmp[j]
    }
    tmp.set(r.x)
  }
  c.finish = () => {
    finish(r)
    const now = lib.metrics(r),
      h = r.h,
      h2 = h * h
    let inertia = 0,
      length = 0,
      angle = 0,
      external = 0,
      normal = 0,
      tangent = 0,
      plane = 0,
      ground = 0,
      positiveTangent = 0
    for (let j = 0; j < dx.length; j++) {
      const m = r.m[Math.floor(j / 3)]
      dx[j] = r.x[j] - r.old[j]
      const w = (m * dx[j]) / h2
      inertia -= 0.5 * m * (dx[j] / h - vel[j]) ** 2
      length += w * ax[j]
      angle += w * bend[j]
      external += dx[j] * r.force[j]
      if (c.floorEnabled) {
        plane += (dx[j] * c.support.budgets[j]) / h2
        ground += (dx[j] * c.support.tangents[j]) / h2
      }
    }
    // undo removes the entire old row. Only the final multipliers remain.
    for (const f of c.active) {
      const d = (k) =>
        (1 - f.s) * dx[3 * f.i + k] +
        f.s * dx[3 * f.i + 3 + k] -
        (1 - f.t) * dx[3 * f.j + k] -
        f.t * dx[3 * f.j + 3 + k]
      const x = d(0),
        y = d(1),
        z = d(2)
      normal += (f.lambda * (x * f.nx + y * f.ny + z * f.nz)) / h2
      const wt = (x * f.tx + y * f.ty + z * f.tz) / h2
      tangent += wt
      positiveTangent += Math.max(0, wt)
    }
    function handWork(g) {
      if (!g) return 0
      let work = 0
      for (let k = 0; k < 3; k++) {
        const j = 3 * g.segment + k
        work += (g.lambda[k] * ((1 - g.t) * dx[j] + g.t * dx[j + 3])) / h2
      }
      return work
    }
    const grip = (c.work ?? 0) - work,
      delta = now.total - prior.total,
      damping = r.lost - drag
    const elasticAxial = length + now.axial - prior.axial,
      elasticBend = angle + now.bending - prior.bending
    const localLoss = c.slideLoss - loss
    const closure =
      delta -
      external -
      grip +
      damping -
      inertia -
      elasticAxial -
      elasticBend -
      normal -
      tangent -
      plane -
      ground
    pending.push({
      delta,
      external,
      grip,
      ...(trial ? { left: handWork(c.grip), right: handWork(c.right) } : {}),
      damping,
      inertia,
      length,
      angle,
      elasticAxial,
      elasticBend,
      normal,
      tangent,
      positiveTangent,
      plane,
      ground,
      localLoss,
      impulseLoss: c.D - impulse,
      closure,
    })
  }
  let error
  for (let i = 0; i < (trial?.ticks ?? (id === 'E08' ? 5 : 0.1) * frequency); i++) {
    trial?.apply(i)
    if (id === 'E08') r.force[288] = -lib.cycle(r.time)
    try {
      c.advance(r)
      trial?.accepted?.(r, c)
    } catch (e) {
      error = String(e)
      break
    }
    for (const p of pending) {
      accepted++
      for (const [key, x] of Object.entries(p)) {
        sum[key] = (sum[key] ?? 0) + x
        positive[key] = (positive[key] ?? 0) + Math.max(0, x)
        negative[key] = (negative[key] ?? 0) + Math.min(0, x)
      }
    }
  }
  const end = lib.metrics(r),
    surface = c.support?.D ?? 0
  const residual = end.total - start.total - sum.external - sum.grip + r.lost + c.slideLoss + surface
  const explained =
    sum.inertia +
    sum.elasticAxial +
    sum.elasticBend +
    sum.normal +
    sum.plane +
    (sum.tangent + c.slideLoss) +
    (sum.ground + surface)
  const safe = c.minLength > 0.5 * r.l && c.bound > 0 && c.maxExcess <= 0.0005 * c.scale
  const pass = !error && safe && Math.abs(sum.closure) < 1e-9 && Math.abs(residual - explained) < 1e-9
  return {
    id,
    frequency,
    passes: lib.passes,
    seconds: r.time,
    accepted,
    retries: c.retries,
    error,
    safe,
    pass,
    start,
    end,
    sum,
    positive,
    negative,
    surface,
    residual,
    explained,
    discrepancy: residual - explained,
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rows = []
  for (const passes of [4, 8]) {
    const lib = await stand(passes)
    for (const hz of passes === 4 ? [1920, 3840] : [1920])
      for (let i = 1; i <= 7; i++) rows.push(energy(lib, 'E0' + i, hz))
    if (passes === 4) rows.push(energy(lib, 'E08'))
  }
  const ref = JSON.parse(readFileSync('results/acceptance-03c.json')).five.energy
  const q = rows.find((x) => x.id === 'E08')
  const E1 = rows.every((x) => x.pass) && Math.abs(q.residual - ref.numericPlus - ref.numericMinus) < 1e-9
  const ratio = Math.abs(q.residual / q.sum.external)
  const report = { E1: E1 ? 'PASS' : 'FAIL', E2: ratio < 0.05 ? 'PASS' : 'FAIL', ratio, rows }
  writeFileSync(process.argv[2] ?? 'results/energy-03d.json', JSON.stringify(report, null, 2) + '\n')
  console.log(
    report.E1,
    report.E2,
    q.sum,
    rows.filter((x) => !x.pass).map((x) => [x.id, x.error, x.discrepancy]),
  )
  assert.ok(E1)
}
