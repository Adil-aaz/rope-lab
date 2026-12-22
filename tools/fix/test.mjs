import { spawnSync } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'
const files = readdirSync('tests')
  .filter((f) => /\.test\.(ts|mjs)$/.test(f))
  .map((f) => 'tests/' + f)
const report = { node: process.version, runs: [] }
for (const fix of [false, true]) {
  const group = files.filter((f) => f.endsWith('fix.test.mjs') === fix)
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    ['--test', '--test-reporter=tap', ...group],
    { encoding: 'utf8' },
  )
  const count = (k) => Number(stdout.match(new RegExp('^# ' + k + ' ([0-9]+)', 'm'))?.[1] ?? -1)
  const ok = status === 0 && count('tests') === count('pass') && count('pass') >= (fix ? 5 : 124)
  const row = {
    id: fix ? 'R02' : 'R01',
    files: group,
    pass: count('pass'),
    fail: count('fail'),
    tests: count('tests'),
    skipped: count('skipped'),
    status: ok ? 'PASS' : 'FAIL',
  }
  report.runs.push(row)
  console.log(row.id, row.pass, row.tests, row.status)
  if (!ok) {
    console.error(stdout, stderr)
    process.exitCode = 1
  }
  writeFileSync('results/tests-fix.json', JSON.stringify(report, null, 2) + '\n')
}
