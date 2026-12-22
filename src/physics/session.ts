import { Acoustics } from './sound.ts'
import { command, loaded } from './bundle.ts'
import type { Rope } from './model.ts'
import { twoHands, Manipulation, sides, type Side, type XYZ } from './manipulation.ts'
import { capture, restore } from './replay.ts'
import { metrics } from './metrics.ts'

export function controls(r: Rope, c: Manipulation, manual: number | null, serial: number) {
  const g = c.grip
  return {
    ...(twoHands(c.mode) || c.right
      ? {
          dual: {
            generation: { ...c.generation },
            right: c.right ? { u: c.right.u, goal: [...c.right.goal] as XYZ } : null,
          },
        }
      : {}),
    manual,
    serial,
    pins: [!r.w[0], !r.w[r.n]],
    mu: [c.staticMu, c.kineticMu, c.support.staticMu, c.support.kineticMu],
    floor: c.floorEnabled,
    grip: g ? { u: g.u, goal: [...g.goal] as XYZ } : null,
  }
}
export type Controls = ReturnType<typeof controls>
export type Action = {
  hand: Side | 'Both'
  type: 'Grab' | 'Move' | 'Release' | 'Reset'
  u?: number
  goal?: XYZ
}
export function actions(prev: Controls | undefined, input: Controls) {
  const out: Action[] = []
  if (!input.dual) return out
  if (!prev) out.push({ hand: 'Both', type: 'Reset' })
  if (prev?.grip && prev.dual?.right && !input.grip && !input.dual.right)
    return [{ hand: 'Both', type: 'Release' } as Action]
  for (const hand of sides) {
    const old = hand === 'Left' ? prev?.grip : prev?.dual?.right
    const next = hand === 'Left' ? input.grip : input.dual.right
    if (!next) {
      if (old) out.push({ hand, type: 'Release' })
      continue
    }
    const fresh = !old || prev?.dual?.generation[hand] !== input.dual.generation[hand]
    if (fresh) out.push({ hand, type: 'Grab', u: next.u })
    if (fresh || next.goal.some((v, i) => v !== old.goal[i]))
      out.push({ hand, type: 'Move', goal: next.goal })
  }
  return out
}
export type Recording = {
  initial: ReturnType<typeof capture>
  events: { tick: number; input: Controls; actions?: Action[] }[]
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
    ...(c.cylinder ? { pegLoss: c.cylinder.D } : {}),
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
  meter = new Acoustics()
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
    if (c.cylinder) c.cylinder.D = data.stats.pegLoss ?? 0
    Object.assign(c, stats)
  }
  apply(input: Controls) {
    const { r, c } = this
    for (const [k, i] of [0, r.n].entries()) if (input.pins[k] !== !r.w[i]) c.anchor(r, i, input.pins[k])
    ;[c.staticMu, c.kineticMu, c.support.staticMu, c.support.kineticMu] = input.mu
    c.floorEnabled = input.floor
    if (input.dual) {
      const { generation, right } = input.dual
      // Drop stale constraints before assigning either new contact.
      for (const hand of sides) {
        const desired = hand === 'Left' ? input.grip : right
        if (!desired || c.generation[hand] !== generation[hand] || c.getGrip(hand)?.u !== desired.u)
          c.release(hand)
      }
      for (const hand of sides) {
        const desired = hand === 'Left' ? input.grip : right
        if (desired) {
          if (!c.getGrip(hand) && !c.grab(r, desired.u, hand)) throw Error('Conflicting recorded grips')
          c.move(desired.goal, hand)
        }
        c.generation[hand] = generation[hand]
      }
      this.serial = input.serial
      return
    }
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
  run(input: Controls, count: number, budget = Infinity, graph = true, sound = false, grabs = 0) {
    const { r, c } = this,
      start = r.ticks,
      t = performance.now(),
      samples: number[][] = []
    const startExtra = c.refinements
    let pairs = 0,
      surfaces = 0
    let error = '',
      acceptedSubsteps = 0
    try {
      if (sound) this.meter.begin()
      this.apply(input)
      for (let i = 0; i < count; i++) {
        this.step(input.manual)
        if (sound) this.meter.observe(r, c, !i, i + 1 === count, grabs)
        acceptedSubsteps += c.substeps
        pairs += c.count
        surfaces += c.support.count
        if (graph && !(r.ticks % 8)) {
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
      audio: sound && r.ticks > start ? this.meter.packet : null,
      acceptedSubsteps,
      pairs,
      surfaces,
      extra: c.refinements - startExtra,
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
        refinedUntil: c.refinedUntil,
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
        workByHand: c.workByHand,
        substeps: c.substeps,
      },
      peg: c.cylinder ? { D: c.cylinder.D, count: c.cylinder.count, load: c.cylinder.load } : null,
      grip: c.grip,
      right: c.right,
      force: c.force,
      rejections: c.rejections.splice(0),
      support: { count: s.count, load: s.load, stuck: s.stuck, sliding: s.sliding, D: s.D },
    }
  }
}
export type Job = {
  sound?: boolean
  grabs?: number
  graph?: boolean
  seq: number
  init?: Checkpoint
  input: Controls
  count: number
}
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
