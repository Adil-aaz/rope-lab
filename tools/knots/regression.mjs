import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
// Retarget the existing test harnesses in memory. Retain their original assertions,
// their input recordings and their paths for the historical versions.
const rows = []
function run(file) {
  const code = readFileSync(file, 'utf8')
    .replaceAll('dist/Rope-04B.html', 'dist/Rope-04D.html')
    .replaceAll('-04b.json', '-04d.json')
    .replaceAll("from '../../src/", "from './src/")
    .replaceAll("from '../src/", "from './src/")
    .replaceAll("from '../fix/", "from './tools/fix/")
    .replaceAll("from './replay03b", "from './tools/replay03b")
  const { status } = spawnSync(process.execPath, ['--input-type=module', '-'], {
    input: code,
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  if (status === 0 && /^tools\/browser(02b|02c)?\.mjs$/.test(file)) {
    const tag = file.slice(13, -4) || 'legacy'
    writeFileSync('results/validation-' + tag + '-04d.json', readFileSync('dist/browser-' + tag + '.json'))
  }
  rows.push({ file, status: status === 0 ? 'PASS' : 'FAIL', exit: status })
  console.log(file, status)
  writeFileSync('results/04D/regression.json', JSON.stringify(rows, null, 2))
}
for (const id of ['03d', '03a', '03b', '03c', '02d', '02c', '02b', '']) run('tools/browser' + id + '.mjs')
run('tools/feel/replay.mjs')
if (rows.some((row) => row.exit !== 0)) process.exitCode = 1
