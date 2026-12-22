import { Session } from '../../src/physics/session.ts'

export function digest(...arrays) {
  let a = 2166136261,
    b = 0x12345678
  for (const f of arrays) {
    const words = new Uint32Array(f.buffer, f.byteOffset, f.length * 2)
    for (const x of words) {
      a = Math.imul(a ^ x, 16777619)
      b = Math.imul(b + x, 1597334677) ^ (b >>> 13)
    }
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}
export function trace(log, detail = 0) {
  const sim = new Session({
    state: log.initial,
    serial: 0,
    stats: { lost: 0, D: 0, maxDepth: 0, slideLoss: 0, peakSpeed: 0, peakStrain: 0, totalWork: 0 },
  })
  const { c, r } = sim,
    rows = [],
    stages = [],
    math = []
  let i = 0,
    manual = null
  const initial = digest(r.x, r.v, r.w, r.force)
  for (let tick = 0; tick < (detail || log.end); tick++) {
    while (log.events[i]?.tick === tick) {
      const input = log.events[i++].input
      sim.apply(input)
      manual = input.manual
    }
    const save = {}
    if (tick + 1 === detail) {
      for (const key of ['bending', 'beforeProjection', 'sweep', 'afterProjection', 'finish']) {
        const fn = c[key].bind(c)
        c[key] = (...args) => {
          stages.push([key, digest(r.x, r.v), math.length])
          return fn(...args)
        }
      }
      for (const key of ['atan2', 'hypot', 'exp']) {
        save[key] = Math[key]
        Math[key] = (...args) => {
          const out = save[key](...args)
          math.push([key, ...args, out])
          return out
        }
      }
    }
    try {
      sim.step(manual)
    } finally {
      Object.assign(Math, save)
    }
    const ids = c.active.map(
      (f) =>
        4 * (f.i * r.n + f.j) +
        (f.slip ? 1 : 0) +
        (f.s === 0 || f.s === 1 || f.t === 0 || f.t === 1 ? 2 : 0),
    )
    const topo = new Float64Array([...ids, -1, ...c.support.active.map((f) => f.first)])
    rows.push([
      digest(r.x, r.v),
      digest(topo),
      digest(new Float64Array(c.tree.keys), new Float64Array(c.candidates)),
      c.substeps,
      c.retries,
      i,
      c.stuck,
      c.sliding,
    ])
  }
  return {
    initial,
    rows,
    stages,
    math,
    x: Array.from(r.x),
    v: Array.from(r.v),
    ticks: r.ticks,
    depth: c.maxDepth,
    strain: c.peakStrain,
  }
}
