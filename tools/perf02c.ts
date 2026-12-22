import { cpus } from 'node:os'
import { writeFileSync } from 'node:fs'
import { grids } from '../src/physics/model.ts'
import { sceneC, type SelfScene } from '../src/physics/selfScenes.ts'
const quantiles = (v: number[]) => {
  v.sort((a, b) => a - b)
  const at = (p: number) => v[Math.ceil(p * v.length) - 1]
  return { p50: at(0.5), p95: at(0.95) }
}
const warmup = 192,
  blocks = 32,
  steps = 16
function bench(name: SelfScene, n: number) {
  const total: number[] = [],
    batch: number[] = [],
    contacts: number[] = [],
    candidates: number[] = []
  const phases = {
    broad: [] as number[],
    narrow: [] as number[],
    normal: [] as number[],
    friction: [] as number[],
  }
  for (const profile of [false, true]) {
    const { r, c } = sceneC(name, n)
    c.profile = profile
    for (let k = 0; k < warmup; k++) c.advance(r)
    for (let b = 0; b < blocks; b++) {
      const start = performance.now()
      for (let k = 0; k < steps; k++) {
        if (profile) {
          const t = c.timing
          t.broad = t.narrow = t.normal = t.friction = 0
          c.advance(r)
          phases.broad.push(t.broad)
          phases.narrow.push(t.narrow)
          phases.normal.push(t.normal)
          phases.friction.push(t.friction)
        } else {
          const t = performance.now()
          c.advance(r)
          total.push(performance.now() - t)
          contacts.push(c.count)
          candidates.push(c.tree.keys.length)
        }
      }
      if (!profile) batch.push(performance.now() - start)
    }
  }
  return {
    name,
    n,
    contacts: quantiles(contacts),
    candidates: quantiles(candidates),
    broad: quantiles(phases.broad),
    narrow: quantiles(phases.narrow),
    normal: quantiles(phases.normal),
    friction: quantiles(phases.friction),
    total: quantiles(total),
    batch: quantiles(batch),
  }
}
const timer: number[] = []
for (let i = 0; i < 20000; i++) {
  const t = performance.now()
  timer.push(performance.now() - t)
}
bench('many', 96)
const rows = grids.flatMap((n) => (['loop', 'parallel', 'many'] as const).map((name) => bench(name, n)))
const data = {
  cpu: cpus()[0].model,
  node: process.version,
  unit: 'ms',
  warmup,
  steps,
  blocks,
  timer: quantiles(timer),
  rows,
}
writeFileSync('results/perf-02c.json', JSON.stringify(data, null, 2) + '\n')
console.table(
  rows.map(({ name, n, contacts, batch, total }) => ({
    name,
    n,
    pairs: contacts.p50,
    total: total.p95,
    batch: batch.p95,
  })),
)
