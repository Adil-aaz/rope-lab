import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { simulate, diagram } from './stand.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'
export async function sweep(name, plans) {
  let failures = 0
  if (!isMainThread) return
  let ix = 0
  await Promise.all(
    Array.from(
      { length: Math.min(4, plans.length) },
      () =>
        new Promise((ok, bad) => {
          const w = new Worker(new URL(import.meta.url))
          const next = () => {
            if (ix >= plans.length) {
              w.terminate()
              ok()
            } else w.postMessage({ i: ix, plan: plans[ix++] })
          }
          w.on('message', (m) => {
            console.log(m.i, m.cross, m.count, m.err ?? '', m.retries)
            if (m.err) failures++
            next()
          })
          w.on('error', bad)
          next()
        }),
    ),
  )
  if (failures) throw Error(name + ' failed: ' + failures)
}
if (!isMainThread)
  parentPort.on('message', ({ i, plan }) => {
    try {
      const { r, c, stages, log } = simulate(plan.p, plan)
      if (plan.tag) {
        mkdirSync('results/04D/corpus', { recursive: true })
        writeFileSync(
          'results/04D/corpus/' + plan.tag + '.json',
          JSON.stringify({
            plan,
            log,
            x: Array.from(r.x),
            beforeRelease: Array.from(stages.at(-2).x),
            formation: Array.from(stages.at(-6)?.x ?? []),
            contacts: c.count,
            retries: c.retries,
          }),
        )
      }
      const q = diagram(r.x)
      parentPort.postMessage({
        i,
        plan,
        cross: q.seq.join(','),
        count: c.count,
        retries: c.retries,
        seq: stages.map((s) => diagram(s.x).seq),
        x: Array.from(r.x),
      })
    } catch (e) {
      parentPort.postMessage({ i, err: String(e) })
    }
  })
