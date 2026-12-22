import { writeFileSync } from 'node:fs'
import { at, bench, dist } from '../../src/physics/manipulation.ts'
import { sample } from '../../src/physics/materials.ts'
import { metrics } from '../../src/physics/metrics.ts'
import { loop, compile } from '../dual/plans.mjs'
import { frame, proof } from '../dual/geometry.mjs'
import { revision } from '../revision03d.mjs'
const rows = []
const mode = process.argv[2] ?? 'factors'
if (!['guard', 'factors', 'screen'].includes(mode)) throw Error('Unknown experiment')
let more = await revision('extra', (f, s) => (f === 'self.ts' ? s.replace('sweep < 16', 'sweep < 24') : s))
const grid = [
  ['base', {}],
  ['EA', { EA: 1200 }],
  ['EI', { EI: 2e-5 }],
  ['density', { density: 0.111 }],
  ['grip', { k: 340 }],
  ['gripDamp', { damp: 2 }],
  ['force', { limit: 3.3 }],
  ['drag', { drag: 0 }],
  ['surface', { surface: 0 }],
  ['rope', { rope: 0 }],
  ['passes', { more: true }],
  ['grid', { n: 192 }],
  ['frequency', { hz: 3840 }],
]
const combo = [
  ['D0', { EA: 1200, k: 340, density: 0.111 }],
  ['D1', { EA: 900, k: 340, density: 0.111, EI: 2e-5 }],
  ['D2', { EA: 1200, k: 340 }],
  ['D3', { EA: 900, k: 300, density: 0.111 }],
  ['D4', { EA: 1000, k: 300, EI: 2e-5 }],
]
const spread = [
  [1, 'L', 0],
  [1, 'R', 96],
  [0, 'L', -750, 60, 0],
  [650, 'R', 750, 60, 0],
  [0, 'L'],
  [480, 'R'],
]
const pull = [
  ...loop,
  [50, 'L'],
  [50, 'R'],
  [25, 'L', 0],
  [36, 'R', 96],
  [760, 'L', -640, 54, 20],
  [1050, 'R', 620, 62, -30],
  [1060, 'L', -810, 90, 100],
  [780, 'R', 820, 65, -70],
  [30, 'L'],
  [640, 'R'],
]
function run(id, cfg, plan, kind) {
  const mat = sample('Flexible')
  if (cfg.density) mat.mass = cfg.density * mat.length
  for (const k of ['EA', 'EI']) if (cfg[k]) mat[k] = cfg[k]
  const { r, c } = (cfg.more ? more.bench : bench)('dual', cfg.n ?? 96, mat)
  r.h = 1 / (cfg.hz ?? 1920)
  if (cfg.drag !== undefined) r.drag = cfg.drag
  if (cfg.surface === 0) c.support.staticMu = c.support.kineticMu = 0
  if (cfg.rope === 0) c.staticMu = c.kineticMu = 0
  const { commands, end } = compile(plan),
    mult = cfg.hz ? 2 : 1
  let m = {
    id,
    kind,
    cfg,
    peakStretch: 0,
    peakSpring: 0,
    peakLag: 0,
    force: 0,
    maxAngle: 0,
    contact: 0,
    substeps: 0,
    releasePeak: 0,
  }
  const frames = []
  try {
    for (let i = 0; i < end * mult; i++) {
      while (commands[0]?.tick * mult === i) {
        const { u, hand, goal, release } = commands.shift()
        if (u != null) {
          if (!c.grab(r, (u * r.n) / 96, hand)) throw Error('missed grip')
          const g = c.getGrip(hand)
          g.stiffness = cfg.k ?? 170
          g.damping = cfg.damp ?? 1.25
          g.limit = cfg.limit ?? 2.2
        }
        if (goal) c.move(goal, hand)
        if (release) c.release(hand)
      }
      c.advance(r)
      m.substeps += c.substeps
      if (c.count) m.contact++
      if (kind === 'pull' && r.ticks >= 4990 * mult && r.ticks <= 5078 * mult)
        frames.push(frame(r, (21 * r.n) / 96, (62 * r.n) / 96))
      const q = metrics(r)
      if (kind === 'spread' && i >= 652 * mult) m.releasePeak = Math.max(m.releasePeak, q.kinetic)
      m.peakStretch = Math.max(m.peakStretch, q.length / mat.length - 1)
      for (const g of [c.grip, c.right])
        if (g) {
          const spring = dist(at(r, g.u), g.target),
            lag = dist(g.goal, g.target)
          m.peakSpring = Math.max(m.peakSpring, spring)
          m.peakLag = Math.max(m.peakLag, lag)
          m.force = Math.max(m.force, g.force)
          if (i === 651 * mult - 1)
            Object.assign(m, { spring, lag, strain: q.length / mat.length - 1, staticN: g.force })
        }
      if (i % 12 === 0)
        for (let j = 3; j < r.x.length - 3; j += 3) {
          let a = 0,
            b = 0,
            d = 0
          for (let k = j; k < j + 3; k++) {
            const x = r.x[k] - r.x[k - 3],
              y = r.x[k + 3] - r.x[k]
            a += x * x
            b += y * y
            d += x * y
          }
          m.maxAngle = Math.max(m.maxAngle, Math.acos(Math.min(1, Math.max(-1, d / Math.sqrt(a * b)))))
        }
    }
  } catch (e) {
    m.stop = String(e)
  }
  if (frames.length > 1) {
    const { status, hits, opening } = proof(frames)
    m.passage = status
    m.hits = hits.length
    m.opening = opening
  }
  Object.assign(m, {
    depth: c.maxDepth,
    peakStrain: c.peakStrain,
    retries: c.retries,
    steps: r.ticks,
    extra: c.refinements,
    rate: c.retries / (r.ticks + c.retries),
    time: r.time,
  })
  console.log(
    id,
    kind,
    m.stop ?? '',
    m.passage ?? '',
    m.hits ?? '',
    m.rate.toFixed(5),
    m.maxAngle.toFixed(2),
    m.spring?.toFixed(4),
  )
  rows.push(m)
  writeFileSync('results/' + mode + '-04b.json', JSON.stringify(rows, null, 2) + '\n')
}
if (mode === 'guard') {
  // Reproduce the pre-integration prototype. Its clock is the rejected
  // substep counter BEFORE rollback. Production uses committed outer ticks.
  for (const wait of [3, 8, 16]) {
    more = await revision('hold' + wait, (f, s) =>
      f !== 'self.ts'
        ? s
        : s
            .replace('const startK = Math.max(', 'const startK = Math.max((this.guard??0)>r.ticks?2:1,')
            .replace('this.retries++', 'this.retries++; this.guard=r.ticks+1+' + wait),
    )
    for (const [EA, k, density] of [
      [900, 230, 0.122],
      [750, 300, 0.122],
      [800, 250, 0.111],
    ])
      run('hold' + wait, { EA, k, density, more: true }, pull, 'pull')
  }
} else if (mode === 'screen') {
  for (const density of [0.122, 0.111])
    for (const k of [250, 300, 230])
      for (const EA of [750, 900, 1100]) run('candidate' + rows.length, { density, k, EA }, pull, 'pull')
} else {
  for (const [id, cfg] of grid) {
    run(id, cfg, spread, 'spread')
    if (['base', 'surface', 'rope', 'passes', 'EI', 'density', 'EA', 'grip', 'drag'].includes(id))
      run(id, cfg, pull, 'pull')
  }
  for (const [id, cfg] of combo) run(id, cfg, pull, 'pull')
}
