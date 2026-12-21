import { saveRun } from './pack03b.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir, cpus } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const revisions = {
  baseline03b: '13be0408cd4b379de16a1bd48be9c92126860f31',
  a: 'b9234368bac1990e6d2bd9757741e3386a2122df',
  d: '16e8be210a9d12fb3ca3cf9aa34652feea02e2d1',
}
export async function api(version) {
  if (!revisions[version]) return import('../src/physics/manipulation.ts')
  const dir = mkdtempSync(join(tmpdir(), 'rope-replay-'))
  try {
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
    for (const file of readdirSync('src/physics').filter((s) => s.endsWith('.ts'))) {
      const ref = revisions[version] + ':src/physics/' + file
      if (!execFileSync('git', ['ls-tree', revisions[version], 'src/physics/' + file]).length) continue
      let code = execFileSync('git', ['show', ref], { encoding: 'utf8' })
      // Observe the old guards, without changing any branch or numerical expression.
      if (file === 'self.ts' && version !== 'baseline03b')
        code = code.replace(
          'this.retries++',
          `
 let W=this.externalWork?.()??0
 for(let j=0;j<x.length;j++)W+=r.force[j]*(x[j]-this.history[j])
 const excess=metrics(r).total-initial.total-W
 ;(this.rejections??=[]).push({ticks,k,travel,depth,excess,limit:this.scale*.0005,active:this.count,found:this.tree.keys.length,reason:travel>.25*d?'travel':depth>.025*d?'depth':'energy'})
 this.retries++`,
        )
      writeFileSync(join(dir, file), code)
    }
    return await import(pathToFileURL(join(dir, 'manipulation.ts')).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
export function knot({ bench, at }, n) {
  const { r, c } = bench('hands', n)
  function xyz(i) {
    const t = (5.6 * i) / 8192 - 2.8
    return [Math.sin(t) + 2 * Math.sin(2 * t), -0.19 * Math.sin(3 * t), Math.cos(t) - 2 * Math.cos(2 * t)]
  }
  const arc = [0]
  for (let i = 1; i <= 8192; i++)
    arc.push(arc[i - 1] + Math.hypot(...xyz(i).map((x, j) => x - xyz(i - 1)[j])))
  let min = Infinity
  for (let i = 0, k = 1; i <= n; i++) {
    const s = (i * arc[8192]) / n
    while (k < 8192 && arc[k] < s) k++
    r.x.set(
      xyz(k - 1 + (s - arc[k - 1]) / (arc[k] - arc[k - 1])).map((x) => (x * 1.44) / arc[8192]),
      3 * i,
    )
    min = Math.min(min, r.x[3 * i + 1])
  }
  for (let i = 0; i <= n; i++) r.x[3 * i + 1] += 0.006 - min
  c.anchor(r, 0, true)
  const B = at(r, n)
  return { r, c, B }
}
export function pull({ r, c, B }) {
  if (!r.ticks) c.grab(r, r.n)
  if (r.time >= 2) c.release()
  else c.move([B[0] - Math.min(1.55, 1.25 * r.time), B[1], B[2]])
}
export function stats(a) {
  a.sort((x, y) => x - y)
  return { p50: a[Math.ceil(0.5 * a.length) - 1], p95: a[Math.ceil(0.95 * a.length) - 1], max: a.at(-1) }
}
export function stress(obj) {
  const { r, c } = obj
  if (r.time < 1.2) pull(obj)
  else {
    c.release()
    r.force[3 * r.n] = -Math.min(12, 2.2 + (r.time - 1.2) * 40)
  }
}
async function run(ver, n, end = false, high = false) {
  const lib = await api(ver)
  const obj = end ? lib.bench('hands', n) : knot(lib, n)
  const { r, c } = obj
  if (end) {
    for (let i = 0; i < 192; i++) c.advance(r)
    c.grab(r, n)
  }
  const b = lib.at(r, n),
    steps = [],
    batch = [],
    pairs = [],
    support = [],
    k = []
  const start = performance.now()
  let error
  try {
    for (let i = 0; i < (end ? 125 : high ? 186 : 360); i++) {
      const t = performance.now()
      if (end) {
        const f = Math.sin((i / 125) * Math.PI)
        c.move([b[0] - 0.19 * f, b[1] + 0.18 * f, b[2] - 0.06 * f])
      }
      for (let j = 0; j < 16; j++) {
        if (high) stress(obj)
        else if (!end) pull(obj)
        const a = performance.now()
        c.advance(r)
        steps.push(performance.now() - a)
        pairs.push(c.count)
        support.push(c.support.count)
        k.push(c.substeps)
      }
      batch.push(performance.now() - t)
    }
  } catch (e) {
    error = String(e)
  }
  const row = {
    ver,
    n,
    end,
    error,
    seconds: r.time,
    ms: performance.now() - start,
    step: stats(steps),
    batch: stats(batch),
    pairs: stats(pairs),
    support: stats(support),
    substeps: stats(k),
    speed: c.peakSpeed,
    strain: c.peakStrain,
    depth: c.maxDepth,
    retries: c.retries,
    rejections: c.rejections,
  }
  console.log(
    ver,
    n,
    end,
    error ?? 'ok',
    row.seconds,
    row.ms,
    row.speed,
    row.strain,
    row.depth,
    row.retries,
    row.rejections?.at(-1),
  )
  return { ...row, high }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.argv.includes('--base')
  const high = process.argv.includes('--stress')
  const rows = []
  for (const ver of base ? ['d', 'a'] : ['b']) {
    if (high) {
      if (ver !== 'd') for (const n of [96, 192, 384]) rows.push(await run(ver, n, false, true))
      continue
    }
    await run(ver, 96, true)
    rows.push(await run(ver, 96, true))
    if (ver !== 'd') for (const n of [96, 192, 384]) rows.push(await run(ver, n))
  }
  saveRun((high ? 'stress-' : '') + (base ? 'baseline' : 'perf') + '-03b', {
    cpu: cpus()[0].model,
    node: process.version,
    revisions,
    rows,
  })
}
