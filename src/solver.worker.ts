import { Session, replay, type Job, type Recording } from './physics/session.ts'
let sim: Session
self.onmessage = ({ data }: MessageEvent<Job | { log: Recording }>) => {
  if ('log' in data) {
    const { r } = replay(data.log)
    self.postMessage({ x: Array.from(r.x), v: Array.from(r.v), ticks: r.ticks })
    return
  }
  const received = performance.timeOrigin + performance.now()
  if (data.init) sim = new Session(data.init)
  const packet = sim.run(data.input, data.count, 10, data.graph, data.sound, data.grabs)
  // Transfer a snapshot. The integrator owns its original arrays across jobs.
  const t = performance.now(),
    r = packet.rope
  const x = r.x.slice(),
    v = r.v.slice(),
    force = r.force.slice()
  const copied = performance.now() - t
  const ready = performance.timeOrigin + performance.now()
  self.postMessage(
    { seq: data.seq, ...packet, rope: { ...r, x, v, force }, received, ready, copied },
    { transfer: [x.buffer, v.buffer, force.buffer] },
  )
}
