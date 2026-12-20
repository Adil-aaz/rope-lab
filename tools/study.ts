import { writeFileSync, mkdirSync } from 'node:fs'
import { cpus } from 'node:os'
import {
  material as mat,
  methods,
  grids,
  dt,
  passes,
  type Method,
  type Rope,
} from '../src/physics/model.ts'
import { metrics } from '../src/physics/metrics.ts'
import { advance, create, type Scene } from '../src/physics/scenes.ts'

const ref = {
  A1: (mat.mass * 9.81 * mat.length) / (2 * mat.EA),
  A2: [1, 2],
  A3: (0.00025 * (mat.length / 8) ** 3) / (3 * mat.EI),
  A4: 0.5 * mat.EA * mat.length * 0.02 ** 2,
}
const limits = { A1: 0.05, A2: 0.05, asym: 0.03, A3: 0.1, peak: 1.05, balance: 0.05, grid: 0.01 }
const err = (a: number, b: number) => Math.abs(a / b - 1)
const energy = ['method,N,drag_s-1,t_s,K_J,Us_J,Ub_J,E_J,Ddrag_J,balance_J,signed_numeric_loss_J,xTip_m']
const shapes = ['method,N,scene,t_s,i,x_m,y_m,z_m']
function sample(id: string, r: Rope) {
  const a = []
  for (let i = 0; i <= r.n; i++) {
    const p = r.x.slice(i * 3, i * 3 + 3)
    shapes.push([r.method, r.n, id, r.time, i, ...p].join(','))
    if (i % (r.n / 96) === 0) a.push(...p)
  }
  return a
}
function until(id: Scene, r: Rope, t: number) {
  while (r.ticks < Math.round(t / r.h)) advance(r, id)
}
function release(n: number, method: Method, drag: number) {
  const r = create('A4', n, method)
  r.drag = drag
  const x0 = r.x[n * 3],
    E0 = metrics(r).total
  let max = E0,
    maxError = 0,
    Kmax = 0,
    first = 0,
    last = 0,
    inward = false
  for (let i = 0; i <= Math.round(3 / dt); i++) {
    if (i) advance(r, 'A4')
    const q = metrics(r),
      bal = q.total + r.lost - E0
    if (i === 1) inward = r.x[n * 3] < x0
    if (i % 16 === 0)
      energy.push(
        [
          method,
          n,
          drag,
          r.time,
          q.kinetic,
          q.axial,
          q.bending,
          q.total,
          r.lost,
          bal,
          -bal,
          r.x[3 * n],
        ].join(','),
      )
    if (i > 0 && r.time <= 1) first += q.total * dt
    if (r.time > 2) last += q.total * dt
    Kmax = Math.max(Kmax, q.kinetic)
    max = Math.max(max, q.total)
    maxError = Math.max(maxError, Math.abs(bal) / E0)
  }
  const final = metrics(r)
  const pass = inward && Kmax > 0 && max / E0 <= limits.peak && (!drag || last < first)
  return {
    E0,
    Kmax,
    final,
    peak: max / E0,
    maxError,
    first,
    last,
    inward,
    numerical: E0 - final.total - r.lost,
    pass,
    balance: maxError <= limits.balance,
  }
}
function run(n: number, method: Method) {
  const a = create('A1', n, method)
  until('A1', a, 5)
  const end = -a.x[3 * n + 1] - mat.length,
    qa = metrics(a),
    weight = qa.left + a.m[0] * a.gravity
  const A1 = {
    end,
    weight,
    metrics: qa,
    error: err(end, ref.A1),
    pass: err(end, ref.A1) <= limits.A1 && err(weight, mat.mass * 9.81) <= 0.05 && qa.rms <= 0.005,
  }
  const b = create('A2', n, method)
  const A2 = ref.A2.map((T, k) => {
    until('A2', b, 11 + 12 * k)
    let left = 0,
      right = 0
    for (let i = 0; i < 1920; i++) {
      advance(b, 'A2')
      left -= b.stretch[0] / dt
      right -= b.stretch[n - 1] / dt
    }
    const q = metrics(b),
      e = Math.max(err(left, T), err(right, T)),
      asym = Math.abs(left - right) / T
    return {
      left,
      right,
      asym,
      error: e,
      metrics: q,
      pass: e <= limits.A2 && asym <= limits.asym && q.rms <= 0.005,
    }
  })
  const c = create('A3', n, method)
  until('A3', c, 6)
  const tip = -c.x[3 * n + 1],
    qc = metrics(c)
  const A3 = {
    tip,
    metrics: qc,
    error: err(tip, ref.A3),
    small: tip < (0.05 * mat.length) / 8,
    pass: err(tip, ref.A3) <= limits.A3 && tip < (0.05 * mat.length) / 8 && qc.rms <= 0.005,
  }
  const A4 = release(n, method, 0),
    damped = release(n, method, 1)
  const sag = create('sag', n, method)
  until('sag', sag, 1)
  const shape = { A1: sample('A1', a), A2: sample('A2', b), A3: sample('A3', c), sag: sample('sag', sag) }
  return { method, n, A1, A2, A3, A4, damped, shape }
}

// Independent axial velocity Verlet reference. Straight unloaded release
// stays collinear by symmetry. The bending force vanishes identically.
function verlet(n: number) {
  const h = 1 / 24000,
    l = mat.length / n,
    mu = mat.mass / n,
    k = mat.EA / l
  const x = Float64Array.from({ length: n + 1 }, (_, i) => i * l * 1.02),
    v = new Float64Array(n + 1)
  let worst = 0,
    last = 0,
    Kmax = 0
  function kick() {
    for (let j = 1; j <= n; j++) {
      const f = k * (j === n ? l + x[j - 1] - x[j] : x[j + 1] - 2 * x[j] + x[j - 1])
      v[j] += (h * 0.5 * f) / (j === n ? mu / 2 : mu)
    }
  }
  for (let i = 1; i <= 72000; i++) {
    kick()
    for (let j = 1; j <= n; j++) x[j] += v[j] * h
    kick()
    let K = 0,
      U = 0
    for (let j = 1; j <= n; j++) {
      if (x[j] <= x[j - 1]) throw Error('Axial reference folded')
      K += 0.5 * (j === n ? mu / 2 : mu) * v[j] ** 2
      U += 0.5 * k * (x[j] - x[j - 1] - l) ** 2
    }
    last = K + U
    Kmax = Math.max(Kmax, K)
    worst = Math.max(worst, err(last, ref.A4))
    if (i % 200 === 0 || i === 1)
      energy.push(['Verlet', n, 0, i * h, K, U, 0, last, 0, last - ref.A4, ref.A4 - last, x[n]].join(','))
  }
  return { n, h, last, worst, Kmax, pass: worst <= limits.balance }
}
const runs = []
const grid = []
for (const method of methods) {
  const set = grids.map((n) => {
    const r = run(n, method)
    console.log(
      method,
      n,
      r.A1.end,
      r.A2.map((a) => a.left),
      r.A3.tip,
      r.A4.final.total,
    )
    return r
  })
  for (let i = 1; i < 3; i++) {
    const a = set[i - 1],
      b = set[i]
    const rms = (x: number[], y: number[]) => Math.sqrt(x.reduce((s, u, j) => s + (u - y[j]) ** 2, 0) / 97)
    const changes = {
      elongation: Math.abs(a.A1.end - b.A1.end) / ref.A1,
      tension: Math.abs(a.A2[1].left - b.A2[1].left) / 2,
      tip: Math.abs(a.A3.tip - b.A3.tip) / ref.A3,
      energy: Math.abs(a.A4.final.total - b.A4.final.total) / ref.A4,
      shape: rms(a.shape.sag, b.shape.sag) / mat.length,
    }
    grid.push({
      method,
      from: a.n,
      to: b.n,
      changes,
      pass: Math.max(...Object.values(changes)) <= limits.grid,
    })
  }
  for (const { shape, ...rest } of set) runs.push(rest)
}
const reference = grids.map(verlet)
mkdirSync('results', { recursive: true })
writeFileSync(
  'results/study.json',
  JSON.stringify({ mat, dt, passes, ref, limits, runs, reference, grid }, null, 2),
)
writeFileSync('results/energy.csv', energy.join('\n') + '\n')
writeFileSync('results/shapes.csv', shapes.join('\n') + '\n')
console.log('Numerics recorded. Benchmarking main-thread CPU.')
const timings = []
for (const method of methods)
  for (const n of grids) {
    const series = []
    for (let run = 0; run < 5; run++) {
      const r = create('sag', n, method)
      until('sag', r, 0.25)
      const times = []
      for (let j = 0; j < 120; j++) {
        const t = performance.now()
        for (let k = 0; k < 16; k++) advance(r, 'sag')
        times.push(performance.now() - t)
      }
      const sorted = times.slice().sort((a, b) => a - b)
      series.push({
        median: sorted[59],
        p95: sorted[113],
        p99: sorted[118],
        msPerSecond: times.reduce((a, b) => a + b),
        times,
      })
    }
    timings.push({ method, n, series })
  }
writeFileSync(
  'results/cpu.json',
  JSON.stringify(
    { cpu: cpus()[0].model, node: process.version, platform: process.platform, timings },
    null,
    2,
  ),
)
