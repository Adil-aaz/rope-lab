import { bench, at, dist } from '../../src/physics/manipulation.ts'
import { workshopMaterial } from '../../src/physics/materials.ts'
import { capture } from '../../src/physics/replay.ts'
import { controls, actions, nextForce } from '../../src/physics/session.ts'
import { tasks, compile, apply } from './plans.mjs'
import { frame, proof } from '../dual/geometry.mjs'
import { writeFileSync } from 'node:fs'
const rows = []
for (const version of ['A', 'D'])
  for (const [id, plan] of Object.entries(tasks)) {
    const { r, c } = bench(
      id === 'turns' || id === 'tension' ? id : 'dual',
      96,
      workshopMaterial(version === 'A'),
    )
    const log = { initial: capture(r, c, c.mode), events: [], end: 0 }
    const { commands, end } = compile(plan)
    const frames = [],
      trace = []
    let tries = 0,
      start = 0,
      redo = 0,
      accepted = 0,
      touched = 0,
      recovered = 0,
      peak = 0,
      peakAngle = 0,
      peakContact = 0,
      maxSlip = 0,
      lag = 0,
      spring = 0,
      stop = null,
      opening = null
    const begin = c.beginAttempt.bind(c),
      undo = c.rollback.bind(c)
    c.beginAttempt = () => {
      start = performance.now()
      tries++
      begin()
    }
    c.rollback = () => {
      undo()
      redo += performance.now() - start
    }
    let ms = 0,
      window = r.x.slice()
    for (let i = 0; i < (end || 3840); i++) {
      let changed = !i
      while (commands[0]?.tick === i) {
        apply(c, r, commands.shift())
        changed = true
      }
      if (changed) {
        const input = controls(r, c, null, c.generation.Left)
        log.events.push({ tick: i, input, actions: actions(log.events.at(-1)?.input, input) })
      }
      if (id === 'tension') r.force[288] = nextForce(r, id, null)
      const before = c.retries,
        slip = c.slipDistance,
        t = performance.now()
      try {
        c.advance(r)
      } catch (e) {
        stop = String(e)
        break
      }
      ms += performance.now() - t
      accepted += c.substeps
      if (before !== c.retries) recovered++
      if (c.count) touched++
      const rate = ((c.slipDistance - slip) * 1920) / Math.max(1, c.sliding)
      maxSlip = Math.max(maxSlip, rate)
      peakContact = Math.max(peakContact, c.load)
      if (id === 'pass' && r.ticks >= 4990 && r.ticks <= 5078) frames.push(frame(r))
      if (r.ticks === 4287 && ['pass', 'archive', 'loosen', 'loop'].includes(id)) {
        const f = frame(r)
        opening = { clearance: f.clearance, closure: f.closure }
      }
      for (const g of [c.grip, c.right])
        if (g) {
          lag = Math.max(lag, dist(g.goal, g.target))
          spring = Math.max(spring, dist(at(r, g.u), g.target))
        }
      if (i % 16 !== 0 && i + 1 !== end && i !== 3839 && i !== 4286 && i !== 5422 && i !== 9233) continue
      const strains = []
      let minR = Infinity,
        angle = 0,
        f = 0,
        minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity,
        minY = Infinity,
        drift = 0,
        px = 0,
        py = 0,
        pz = 0,
        l = 0
      for (let j = 0; j < r.n; j++) {
        const k = j * 3,
          x = r.x[k + 3] - r.x[k],
          y = r.x[k + 4] - r.x[k + 1],
          z = r.x[k + 5] - r.x[k + 2],
          d = Math.hypot(x, y, z)
        if (j) {
          const a = Math.acos(Math.max(-1, Math.min(1, (x * px + y * py + z * pz) / (l * d))))
          angle = Math.max(angle, a)
          minR = Math.min(minR, r.l / (2 * Math.max(1e-12, Math.sin(a / 2))))
        }
        px = x
        py = y
        pz = z
        l = d
        strains.push(d / r.l - 1)
        minY = Math.min(minY, r.x[k + 1])
        f = Math.max(f, -r.stretch[j] / r.h ** 2)
        drift += Math.hypot(...r.x.slice(k, k + 3).map((x, a) => x - window[k + a])) ** 2
        if (j >= 21 && j <= 62) {
          minX = Math.min(minX, r.x[k])
          maxX = Math.max(maxX, r.x[k])
          minZ = Math.min(minZ, r.x[k + 2])
          maxZ = Math.max(maxZ, r.x[k + 2])
        }
      }
      window.set(r.x)
      strains.sort((x, y) => x - y)
      peak = Math.max(peak, f)
      peakAngle = Math.max(peakAngle, angle)
      trace.push([
        r.ticks,
        minR,
        angle,
        strains[0],
        strains[48],
        strains[91],
        strains[95],
        f,
        c.load,
        c.support.load,
        rate,
        maxX - minX,
        maxZ - minZ,
        Math.sqrt(drift / r.n),
        minY,
        c.count,
        c.traction,
        c.retries,
        c.substeps,
      ])
    }
    log.end = r.ticks
    if (version === 'D' && ['pass', 'archive', 'loosen', 'lift', 'sag', 'tension'].includes(id))
      writeFileSync('results/replay-' + id + '-04b.json', JSON.stringify(log) + '\n')
    const row = {
      version,
      id,
      stop,
      ticks: r.ticks,
      accepted,
      tries,
      retries: c.retries,
      recovered,
      affected: new Set(c.rejections.map((e) => e.ticks)).size,
      reasons: Object.fromEntries(
        Object.entries(Object.groupBy(c.rejections, (e) => e.reason)).map(([k, v]) => [k, v.length]),
      ),
      retryMs: redo,
      ms,
      rate: (r.time * 1000) / ms,
      simSeconds: r.time,
      peak,
      peakAngle,
      peakContact,
      maxSlip,
      lag,
      spring,
      touched,
      depth: c.maxDepth,
      bound: c.bound,
      travel: c.maxTravel,
      min: c.minLength,
      strain: c.peakStrain,
      excess: c.maxExcess,
      limit: 0.0005 * c.scale,
      opening,
      passage: frames.length > 1 ? proof(frames) : null,
      trace,
    }
    rows.push(row)
    console.log(version, id, row.stop, row.retries, row.tries, row.passage?.status, row.rate.toFixed(2))
    writeFileSync('results/motion-04b.json', JSON.stringify(rows) + '\n')
  }
