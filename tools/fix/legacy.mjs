import { spawnSync } from 'node:child_process'
import { writeFileSync, copyFileSync } from 'node:fs'
const rows = []
for (const id of ['03d', '03a', '03b', '03c', '02d', '02c', '02b', '']) {
  const file = 'tools/browser' + id + '.mjs'
  const { status } = spawnSync(process.execPath, [file], { stdio: 'inherit' })
  const tag = id || 'legacy'
  if (status === 0 && ['legacy', '02b', '02c'].includes(tag))
    copyFileSync('dist/browser-' + tag + '.json', 'results/validation-' + tag + '-04b.json')
  rows.push({ file, status: status === 0 ? 'PASS' : 'FAIL', exit: status })
  writeFileSync('results/regression-04b.json', JSON.stringify(rows, null, 2) + '\n')
  console.log(file, status)
}
if (rows.some((x) => x.exit !== 0)) process.exitCode = 1
