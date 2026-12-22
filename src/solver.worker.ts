import { Session, replay, type Job, type Recording } from './physics/session.ts'
let sim: Session
self.onmessage = ({ data }: MessageEvent<Job | { log: Recording }>) => {
  if ('log' in data) {
    const { r } = replay(data.log)
    self.postMessage({ x: Array.from(r.x), v: Array.from(r.v), ticks: r.ticks })
    return
  }
  if (data.init) sim = new Session(data.init)
  self.postMessage({ seq: data.seq, ...sim.run(data.input, data.count, 10) })
}
