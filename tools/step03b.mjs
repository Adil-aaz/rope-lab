import { readFileSync } from 'node:fs'
import { restore } from '../src/physics/replay.ts'
const { state } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const { r, c } = restore(state)
try {
  c.advance(r)
  console.log({ time: r.time, k: c.substeps, count: c.count, depth: c.lastDepth })
} catch (error) {
  console.error(String(error))
  process.exitCode = 1
} finally {
  console.table(c.rejections)
}
