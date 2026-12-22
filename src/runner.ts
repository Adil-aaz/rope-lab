/// <reference types="vite/client" />
import Solver from './solver.worker.ts?worker&inline'
import {
  controls,
  actions,
  checkpoint,
  type Job,
  type Reply,
  type Recording,
  type Controls,
} from './physics/session.ts'
import type { Manipulation } from './physics/manipulation.ts'
import type { Rope } from './physics/model.ts'
import { capture } from './physics/replay.ts'

export async function replayInWorker(log: Recording) {
  const other = new Solver()
  try {
    return await new Promise((resolve, reject) => {
      other.onmessage = ({ data }) => resolve(data)
      other.onerror = (e) => reject(new Error(e.message))
      other.postMessage({ log })
    })
  } finally {
    other.terminate()
  }
}

// The last acknowledged state is the only state the renderer and exports see.
// One bounded request in flight. Invalidation discards speculative work and
// restarts from the visible tick, including the grip's actual slew target.
export class Runner {
  sound = false
  worker = new Solver()
  log: Recording | null = null
  serial = 0
  seq = 0
  restart = true
  lastGrip: Manipulation['grip'] = null
  lastInput = ''
  pending: {
    right: Manipulation['right']
    input: Controls
    seq: number
    grip: Manipulation['grip']
    sent: number
  } | null = null
  stats = { batches: 0, ms: 0, roundtrip: 0, acceptedSubsteps: 0, rejectedAttempts: 0 }
  inspect = new URLSearchParams(location.search).has('inspect')
  packets: number[][] = []
  drawMs = 0
  maxDebt = 0
  reset(r: Rope, c: Manipulation | null) {
    this.cancel()
    this.lastGrip = null
    this.serial = 0
    this.lastInput = ''
    this.stats = { batches: 0, ms: 0, roundtrip: 0, acceptedSubsteps: 0, rejectedAttempts: 0 }
    this.packets = []
    this.maxDebt = this.drawMs = 0
    this.log = c ? { initial: capture(r, c, c.mode), events: [], end: r.ticks } : null
  }
  cancel() {
    this.pending = null
    this.restart = true
  }
  send(r: Rope, c: Manipulation, manual: number | null, count: number) {
    if (this.pending) return
    if (c.grip !== this.lastGrip) {
      this.serial++
      this.lastGrip = c.grip
    }
    const input = controls(r, c, manual, this.serial)
    const seq = ++this.seq
    const job: Job = { seq, input, count, graph: !document.body.classList.contains('game') }
    if (this.sound) {
      const prev = this.log?.events.at(-1)?.input
      job.sound = true
      const left =
        input.grip &&
        (!prev?.grip ||
          (input.dual
            ? prev.dual?.generation.Left !== input.dual.generation.Left
            : input.serial !== prev.serial))
      const right =
        input.dual?.right &&
        (!prev?.dual?.right || prev.dual.generation.Right !== input.dual.generation.Right)
      job.grabs = (left ? 1 : 0) | (right ? 2 : 0)
    }
    if (this.restart) {
      job.init = checkpoint(r, c, this.serial)
      this.restart = false
    }
    this.pending = { right: c.right, input, seq, grip: c.grip, sent: performance.now() }
    this.worker.postMessage(job)
  }
  record(tick: number, input: Controls) {
    const key = JSON.stringify(input)
    if (key !== this.lastInput) {
      this.log?.events.push({
        tick,
        input,
        ...(input.dual ? { actions: actions(this.log.events.at(-1)?.input, input) } : {}),
      })
      this.lastInput = key
    }
  }
  commit(r: Rope, c: Manipulation, data: Reply) {
    const p = this.pending
    if (!p || data.seq !== p.seq) return false
    this.pending = null
    if (data.start !== r.ticks) throw Error('Unexpected simulation tick')
    const arrival = performance.now()
    this.stats.batches++
    this.stats.acceptedSubsteps += data.acceptedSubsteps
    this.stats.rejectedAttempts += data.rejections.length
    this.stats.ms += data.ms
    this.stats.roundtrip = performance.now() - p.sent
    this.record(data.start, p.input)
    Object.assign(r, data.rope)
    if (this.log) this.log.end = r.ticks
    Object.assign(c, data.contact)
    Object.assign(c.support, data.support)
    if (c.cylinder && data.peg) Object.assign(c.cylinder, data.peg)
    c.retries += data.rejections.length
    c.rejections.push(...data.rejections)
    c.force = data.force
    for (const key of ['grip', 'right'] as const) {
      const live = c[key],
        reply = data[key]
      if (live && reply && live === p[key]) Object.assign(live, reply, { goal: live.goal })
    }
    if (this.inspect && this.packets.length < 48000) {
      const a = data.safety
      this.packets.push([
        data.ms,
        data.received - performance.timeOrigin - p.sent,
        data.ready - data.received,
        data.copied,
        performance.timeOrigin + arrival - data.ready,
        performance.now() - arrival,
        data.acceptedSubsteps,
        data.rejections.length,
        data.rope.ticks - data.start,
        data.contact.maxDepth,
        data.contact.peakStrain,
        data.contact.peakSpeed,
        a.travel,
        a.bound,
        a.min,
        a.excess,
        a.limit,
        data.pairs,
        data.surfaces,
        data.extra,
      ])
    }
    return true
  }
}
