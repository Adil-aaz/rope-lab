import { cpus } from 'node:os'
import { writeFileSync } from 'node:fs'
import { bench, benches, at, type XYZ } from '../src/physics/manipulation.ts'
import { sceneC } from '../src/physics/selfScenes.ts'
const pct = (a: number[]) => {
  a.sort((x, y) => x - y)
  const get = (p: number) => a[Math.ceil(p * a.length) - 1]
  return { p50: get(0.5), p95: get(0.95) }
}
const warmup = 192,
  blocks = 125
function measure(id: string) {
  const { r, c } = bench(id === 'table' ? 'table' : id === 'thread' ? 'thread' : 'hands')
  if (id === 'anchors') {
    c.anchor(r, 0, true)
    c.anchor(r, 96, true)
  }
  for (let i = 0; i < warmup; i++) c.advance(r)
  const u = id === 'table' ? 46 : id === 'middle' || id === 'anchors' ? 48.5 : 96
  c.grab(r, u)
  const start = at(r, u)
  const steps: number[] = [],
    batch: number[] = [],
    commands: number[] = [],
    pairs: number[] = [],
    solid: number[] = []
  let command: XYZ = start
  for (let b = 0; b < blocks; b++) {
    const t = b / blocks,
      f = Math.sin(t * Math.PI)
    if (id === 'thread')
      command = b < 30 ? [0.45, 0.115, 0.115] : b < 90 ? [0, 0.252, 0.113] : [0, 0.252, -0.12]
    else
      command = [
        start[0] - (id === 'end' ? 0.19 : 0.045) * f,
        start[1] + (id === 'table' ? 0.09 : 0.18) * f,
        start[2] - 0.06 * f,
      ]
    const a = performance.now()
    c.move(command)
    for (let j = 0; j < 16; j++) {
      const p = performance.now()
      c.advance(r)
      steps.push(performance.now() - p)
      pairs.push(c.count)
      solid.push(c.support.count)
    }
    batch.push(performance.now() - a)
  }
  // Batch identical input-only calls for clock resolution. This excludes
  // browser event dispatch and the actual constraint solve.
  for (let b = 0; b < blocks; b++) {
    const t = performance.now()
    for (let j = 0; j < 256; j++) c.move(command)
    commands.push((performance.now() - t) / 256)
  }
  return {
    id,
    steps: pct(steps),
    batch: pct(batch),
    commands: pct(commands),
    pairs: pct(pairs),
    support: pct(solid),
    simultaneous: c.simultaneous,
    retries: c.retries,
  }
}
function smoke(n: number) {
  return benches.map((mode) => {
    const { r, c } = bench(mode, n)
    for (let i = 0; i < 100; i++) c.advance(r)
    c.grab(r, n)
    c.move([0.1, 0.25, 0.14])
    for (let i = 0; i < 600; i++) c.advance(r)
    c.release()
    for (let i = 0; i < 600; i++) c.advance(r)
    return { mode, n, speed: c.peakSpeed, strain: c.peakStrain, depth: c.maxDepth, retries: c.retries }
  })
}
measure('thread')
const rows = ['end', 'middle', 'anchors', 'thread', 'table'].map(measure)
const baseline = (['loop', 'parallel', 'many'] as const).map((mode) => {
  const { r, c } = sceneC(mode, 96)
  for (let j = 0; j < warmup; j++) c.advance(r)
  const batches: number[] = [],
    step: number[] = []
  for (let b = 0; b < 32; b++) {
    const t = performance.now()
    for (let j = 0; j < 16; j++) {
      const start = performance.now()
      c.advance(r)
      step.push(performance.now() - start)
    }
    batches.push(performance.now() - t)
  }
  return { mode, steps: pct(step), batch: pct(batches) }
})
const data = {
  node: process.version,
  cpu: cpus()[0].model,
  unit: 'ms',
  n: 96,
  warmup,
  blocks,
  rows,
  baseline,
  extra: [96, 192, 384].flatMap(smoke),
}
writeFileSync('results/perf-02d.json', JSON.stringify(data, null, 2) + '\n')
console.log(rows, baseline)
