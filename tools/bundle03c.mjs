import { bench, at, dist } from '../src/physics/manipulation.ts'
import { sample } from '../src/physics/materials.ts'
import { cycle } from '../src/physics/bundle.ts'
import { experiment } from './checks03b.mjs'
import { Closest } from '../src/physics/pairs.ts'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function drift(r, x) {
  let max = 0
  for (let i = 0; i <= r.n; i++) max = Math.max(max, dist(at(r, i), at(r, i, x)))
  return max
}
export function audit(r, c) {
  const keys = new Set(c.tree.keys),
    f = new Closest()
  let checked = 0,
    missed = 0
  for (let i = 0; i < r.n; i++)
    for (let j = i + c.tree.skip + 1; j < r.n; j++)
      if (f.measure(r.x, i, j) <= r.mat.diameter) {
        checked++
        if (!keys.has(i * r.n + j)) missed++
      }
  return { checked, missed }
}
export function compression(seconds = 15, smooth = false, n = 96, profile = 'Flexible') {
  const { r, c } = bench('tension', n, sample(profile)),
    e = experiment({ r, c })
  if (smooth) c.staticMu = c.kineticMu = 0
  const windows = [],
    steps = 1920 * seconds
  let ref,
    maxDrift = 0,
    minPairs = Infinity,
    error
  for (let tick = 0; tick < steps; tick++) {
    r.force[3 * n] = -cycle(r.time)
    try {
      e.advance()
    } catch (err) {
      error = String(err)
      break
    }
    if (r.ticks === 17280) ref = r.x.slice()
    if (r.ticks > 17280 && r.ticks <= 19200) {
      maxDrift = Math.max(maxDrift, drift(r, ref))
      minPairs = Math.min(minPairs, c.count)
    }
    const i = Math.floor(tick / 480)
    const a = (windows[i] ??= {
      end: (i + 1) / 4,
      normal: 0,
      limit: 0,
      friction: 0,
      stick: 0,
      slip: 0,
      travel: 0,
      tension: Array(5).fill(0),
    })
    a.normal += c.load / 480
    a.limit += (c.staticMu * c.load) / 480
    a.friction += c.traction / 480
    a.stick += c.stuck
    a.slip += c.sliding
    a.travel = c.slipDistance
    for (let j = 0; j < 5; j++) {
      const u = Math.floor(((n - 1) * j) / 4)
      a.tension[j] += (r.mat.EA * (dist(at(r, u + 1), at(r, u)) / r.l - 1)) / 480
    }
  }
  const data = e.report()
  const safe = data.safe && data.minLength > 0.5 * r.l && !error
  const [lo, hi, free, reload] = [0, 7, 13, 19].map((i) => windows[i])
  const average = (i) => windows.slice(i - 4, i).reduce((s, a) => s + a.normal, 0) / 4
  return {
    ...data,
    error,
    smooth,
    n,
    maxDrift,
    minPairs,
    windows,
    lastReject: c.rejections.at(-1),
    tighten:
      safe &&
      hi &&
      hi.normal - lo.normal > 0.1 &&
      hi.limit - lo.limit > 0.04 &&
      hi.tension[4] - lo.tension[4] > 0.5 &&
      hi.stick > 0 &&
      hi.travel > 0,
    release:
      safe &&
      reload &&
      free.normal < hi.normal * 0.9 &&
      reload.normal > free.normal + 0.1 &&
      reload.travel - hi.travel > 0.001 &&
      reload.stick > 0,
    hold: safe && seconds === 15 && minPairs >= 1 && maxDrift <= 0.01 && average(60) < average(40),
    loadedMean: average(40),
    releasedMean: average(60),
  }
}
export function stack(diameter = 0.012, long = false) {
  const { r, c } = bench('turns', 96, { ...sample('Flexible'), diameter }),
    e = experiment({ r, c })
  const start = r.x.slice(),
    diff = () => {
      let s = 0
      for (let i = 0; i < 32; i++)
        s += (r.x[3 * (i + 65)] - start[3 * (i + 65)] - r.x[3 * i] + start[3 * i]) / 32
      return s
    }
  let checked = 0,
    missed = 0,
    both = 0,
    shift = 0,
    ref,
    maxDrift = 0,
    contactTicks = 0,
    error,
    slip = 0,
    peakLoad = 0
  for (let tick = 0; tick < (long ? 19200 : 1920); tick++) {
    if (!long)
      for (let i = 65; i <= 96; i++) r.force[3 * i] = r.time >= 0.25 && r.time < 0.5 ? r.m[i] * 6 : 0
    try {
      e.advance()
    } catch (err) {
      error = String(err)
      break
    }
    if (c.count) contactTicks++
    slip += c.sliding
    peakLoad = Math.max(peakLoad, c.load)
    if (
      c.active.some((f) => f.i < 32 && f.j >= 32 && f.j < 64) &&
      c.active.some((f) => f.i >= 32 && f.i < 64 && f.j >= 64)
    )
      both++
    if (!long && r.ticks % 16 === 0) {
      const q = audit(r, c)
      checked += q.checked
      missed += q.missed
    }
    if (r.ticks === 17280) ref = r.x.slice()
    if (ref) maxDrift = Math.max(maxDrift, drift(r, ref))
    shift = Math.max(shift, Math.abs(diff()))
  }
  const data = e.report()
  return {
    ...data,
    error,
    diameter,
    peakLoad,
    slip,
    checked,
    missed,
    both,
    shift,
    maxDrift,
    contactTicks,
    finalPairs: c.count,
    lastReject: c.rejections.at(-1),
    pass:
      !error &&
      data.safe &&
      data.minLength > 0.5 * r.l &&
      (long
        ? data.energy.balance <= 1e-5
        : both > 0 && data.peakPairs >= 3 && shift > 0.001 && slip > 0 && checked > 0 && !missed),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [id, run] of Object.entries({
    cycle: () => compression(),
    smooth: () => compression(2, true),
    stack: () => stack(),
    thin: () => stack(0.01),
    thick: () => stack(0.014),
    rest: () => stack(0.012, true),
  })) {
    const q = run()
    console.log(
      id,
      q.seconds,
      q.error,
      q.pass,
      q.tighten,
      q.release,
      q.hold,
      q.maxDrift,
      q.energy.balance,
      q.retries,
    )
    writeFileSync('results/' + id + '-03c.json', JSON.stringify(q, null, 2) + '\n')
  }
}
