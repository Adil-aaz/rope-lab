import { writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

// Keep every attempt for replay analysis without a multi-megabyte inline table.
export function saveRun(stem, data) {
  const entries = []
  const file = stem + '-rejections.jsonl.gz'
  for (const row of data.rows) {
    const { rejections } = row
    if (!rejections?.length) continue
    row.reasons = {}
    for (const event of rejections) {
      row.reasons[event.reason] = (row.reasons[event.reason] ?? 0) + 1
      entries.push(JSON.stringify({ ver: row.ver, n: row.n, ...event }))
    }
    row.lastAttempts = rejections.slice(-8)
    delete row.rejections
  }
  data.log = file
  writeFileSync('results/' + file, gzipSync(entries.join('\n') + '\n'))
  writeFileSync('results/' + stem + '.json', JSON.stringify(data, null, 2) + '\n')
}
