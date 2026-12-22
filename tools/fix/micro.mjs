// build.mjs places this entry beside each variant's physics directory.
import { restore } from './physics/replay.ts'
import { cycle } from './physics/bundle.ts'
self.onmessage = ({ data: { id, state, B } }) => {
  const { r, c } = restore(state)
  const block = new Float64Array(192 * r.x.length)
  let k = 0,
    contacts = 0,
    supports = 0,
    ms = 0
  for (let j = 0; j < 96; j++) {
    if (id === 5) c.move([B[0] - Math.min(1.55, 1.25 * r.time), B[1], B[2]])
    if (id >= 6) r.force[3 * r.n] = -cycle(r.time)
    const t = performance.now()
    c.advance(r)
    ms += performance.now() - t
    block.set(r.x, 2 * j * r.x.length)
    block.set(r.v, (2 * j + 1) * r.x.length)
    k += c.substeps
    contacts += c.count
    supports += c.support.count
  }
  self.postMessage({
    id,
    n: r.n,
    tick: state.ticks,
    ms,
    k,
    contacts,
    supports,
    retries: c.retries,
    hash: digest(block),
    depth: c.maxDepth,
    travel: c.maxTravel,
    strain: c.peakStrain,
    speed: c.peakSpeed,
    bound: c.bound,
    min: c.minLength,
    excess: c.maxExcess,
    limit: 0.0005 * c.scale,
    safe:
      block.every(Number.isFinite) &&
      c.maxDepth <= 0.025 * r.mat.diameter &&
      c.maxTravel <= 0.25 * r.mat.diameter &&
      c.minLength > 0.5 * r.l &&
      c.bound > 0 &&
      c.maxExcess <= 0.0005 * c.scale,
  })
}
