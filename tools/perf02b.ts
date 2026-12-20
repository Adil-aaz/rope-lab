import { wrap, demo } from '../src/physics/experiments.ts'
import { step, passes, grids, dt } from '../src/physics/model.ts'
import { metrics } from '../src/physics/metrics.ts'
import { cpus } from 'node:os'
import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
const entries = []
const quant = (a: number[], f: number) => a.slice().sort((x, y) => x - y)[Math.ceil(f * a.length) - 1]
for (const n of grids)
  for (const mode of ['02A', 'normal', 'wrap', 'floor', 'box']) {
    const times: number[] = [],
      blocks: number[] = [],
      counts: number[] = [],
      friction: number[] = [],
      heap = []
    let retries = 0,
      energyRetries = 0,
      maxSubdivision = 0,
      bad = 0,
      maxDepth = 0
    for (let run = 0; run < 3; run++) {
      const { r, c } =
        mode === 'normal'
          ? wrap(n, 0.36, 0, 0)
          : mode === 'box' || mode === 'floor'
            ? demo(mode, n)
            : wrap(n, 0.36)
      function advance() {
        if (mode === '02A') step(r)
        else c.advance(r)
      }
      // Identical loaded arc, 50 ms warm-up, 0.5 s recorded per run.
      for (let i = 0; i < 96; i++) advance()
      const start = process.memoryUsage()
      for (let k = 0; k < 60; k++) {
        let block = 0
        for (let j = 0; j < 16; j++) {
          const t = performance.now()
          advance()
          const cost = performance.now() - t
          times.push(cost)
          block += cost
          counts.push(c.count)
          friction.push(c.stuck + c.sliding)
          maxSubdivision = Math.max(maxSubdivision, c.substeps)
        }
        blocks.push(block)
        if (!Number.isFinite(metrics(r).total)) bad++
      }
      const end = process.memoryUsage()
      heap.push({ heapChange: end.heapUsed - start.heapUsed, rss: end.rss, arrayBuffers: end.arrayBuffers })
      retries += c.retries
      energyRetries += c.energyRetries
      maxDepth = Math.max(maxDepth, c.maxDepth)
    }
    const p95 = quant(blocks, 0.95)
    const summary = {
      mode,
      n,
      p50: quant(times, 0.5),
      p95: quant(times, 0.95),
      block50: quant(blocks, 0.5),
      block95: p95,
      budget: p95 <= 4,
      normalMean: counts.reduce((x, y) => x + y) / counts.length,
      normalMax: Math.max(...counts),
      tangentMean: friction.reduce((x, y) => x + y) / friction.length,
      maxDepth,
      maxSubdivision,
      retries,
      energyRetries,
      bad,
    }
    entries.push({ ...summary, heap, blocks, times })
    console.log(mode, n, summary.p50, summary.p95, p95)
  }
writeFileSync(
  'results/perf-02b.json',
  JSON.stringify({ node: process.version, cpu: cpus()[0].model, dt, passes, entries }) + '\n',
)
