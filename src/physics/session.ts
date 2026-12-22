import { command, loaded } from './bundle.ts'
import type { Rope } from './model.ts'
import { Manipulation, type XYZ } from './manipulation.ts'
import { capture, restore } from './replay.ts'
import { metrics } from './metrics.ts'

export function controls(r: Rope, c: Manipulation, manual: number | null, serial: number) {
  const g = c.grip
  return {
    manual,
    serial,
    pins: [!r.w[0], !r.w[r.n]],
    mu: [c.staticMu, c.kineticMu, c.support.staticMu, c.support.kineticMu],
    floor: c.floorEnabled,
    grip: g ? { u: g.u, goal: [...g.goal] as XYZ } : null,
  }
}
export type Controls = ReturnType<typeof controls>
export type Recording = {
  initial: ReturnType<typeof capture>
  events: { tick: number; input: Controls }[]
  end: number
}
export function nextForce(r: Rope, id: string, manual: number | null) {
  const f = -r.force[3 * r.n],
    target = manual ?? command(id, r.time)
  return manual === null ? -target : -(f + Math.max(-3 * r.h, Math.min(3 * r.h, target - f)))
}
function counters(r: Rope, c: Manipulation) {
  return {
    lost: r.lost,
    slideLoss: c.slideLoss,
    D: c.support.D,
    maxDepth: c.maxDepth,
    peakStrain: c.peakStrain,
    peakSpeed: c.peakSpeed,
    totalWork: c.totalWork,
  }
}
export function checkpoint(r: Rope, c: Manipulation, serial: number) {
  return { state: capture(r, c, c.mode), serial, stats: counters(r, c) }
}
export type Checkpoint = ReturnType<typeof checkpoint>
export class Session {
  r: Rope
  c: Manipulation
  serial: number
  constructor(data: Checkpoint) {
    const { r, c } = restore(data.state)
    if (!(c instanceof Manipulation)) throw Error('Expected interactive scene')
    this.r = r
    this.c = c
    this.serial = data.serial
    const { lost, D, ...stats } = data.stats
    r.lost = lost
    c.support.D = D
    Object.assign(c, stats)
  }
  apply(input: Controls) {
    const { r, c } = this
    for (const [k, i] of [0, r.n].entries()) if (input.pins[k] !== !r.w[i]) c.anchor(r, i, input.pins[k])
    ;[c.staticMu, c.kineticMu, c.support.staticMu, c.support.kineticMu] = input.mu
    c.floorEnabled = input.floor
    const g = input.grip
    if (!g) c.release()
    else {
      if (this.serial !== input.serial || c.grip?.u !== g.u) {
        if (!c.grab(r, g.u)) throw Error('Invalid recorded grip')
      }
      c.move(g.goal)
    }
    this.serial = input.serial
  }
  step(manual: number | null) {
    const { r, c } = this
    if (loaded(c.mode)) r.force[3 * r.n] = nextForce(r, c.mode, manual)
    c.advance(r)
  }
  run(input: Controls, count: number, budget = Infinity) {
    const { r, c } = this,
      start = r.ticks,
      t = performance.now(),
      samples: number[][] = []
    let error = '',
      acceptedSubsteps = 0
    try {
      this.apply(input)
      for (let i = 0; i < count; i++) {
        this.step(input.manual)
        acceptedSubsteps += c.substeps
        if (!(r.ticks % 8)) {
          const q = metrics(r)
          samples.push([q.kinetic, q.axial, q.bending, q.total])
        }
        if (performance.now() - t >= budget) break
      }
    } catch (e) {
      error = String(e)
    }
    const s = c.support
    return {
      start,
      acceptedSubsteps,
      safety: {
        travel: c.maxTravel,
        bound: c.bound,
        min: c.minLength,
        excess: c.maxExcess,
        limit: 0.0005 * c.scale,
      },
      error,
      samples,
      ms: performance.now() - t,
      rope: { ticks: r.ticks, time: r.time, x: r.x, v: r.v, force: r.force, lost: r.lost },
      contact: {
        scale: c.scale,
        slideLoss: c.slideLoss,
        active: c.active,
        load: c.load,
        traction: c.traction,
        sliding: c.sliding,
        stuck: c.stuck,
        peakStrain: c.peakStrain,
        peakSpeed: c.peakSpeed,
        maxDepth: c.maxDepth,
        totalWork: c.totalWork,
        substeps: c.substeps,
      },
      grip: c.grip,
      force: c.force,
      rejections: c.rejections.splice(0),
      support: { count: s.count, load: s.load, stuck: s.stuck, sliding: s.sliding, D: s.D },
    }
  }
}
export type Job = { seq: number; init?: Checkpoint; input: Controls; count: number }
export type Reply = ReturnType<Session['run']> & {
  seq: number
  received: number
  ready: number
  copied: number
}
export function replay(log: Recording) {
  const sim = new Session({
    state: log.initial,
    serial: 0,
    stats: { lost: 0, D: 0, maxDepth: 0, slideLoss: 0, peakSpeed: 0, peakStrain: 0, totalWork: 0 },
  })
  let i = 0,
    manual: number | null = null
  if (!Number.isSafeInteger(log.end) || log.end < sim.r.ticks) throw Error('Invalid end tick')
  while (true) {
    while (log.events[i]?.tick === sim.r.ticks) {
      const input = log.events[i++].input
      sim.apply(input)
      manual = input.manual
    }
    if (sim.r.ticks === log.end) break
    sim.step(manual)
  }
  if (i !== log.events.length) throw Error('Invalid event order')
  return sim
}
