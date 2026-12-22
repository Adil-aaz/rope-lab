// Run after the complete campaign. A missing experiment is a failure to
// assemble the evidence, never a zero error or an implicitly passing gate.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const read = (k) => JSON.parse(readFileSync('results/' + k + '-04b.json'))
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const sha = hash('artifacts/Rope-04B.html'),
  audio = read('audio'),
  game = read('game'),
  offline = read('offline')
const perf = read('summary'),
  replay = read('determinism'),
  tests = read('tests'),
  old = read('regression')
const { curves, hands } = read('calibration'),
  motion = read('motion'),
  energy = read('energy')
const all = [...motion, ...energy],
  proof = motion.filter((q) => q.id === 'pass')
const list = curves.filter((q) => q.id === 'D'),
  atLimit = (id) => curves.find((q) => q.id === id && q.N === 2.2).loaded.strain
const hand = (id) => hands.find((q) => q.id === id && q.mode === 'static')
const pull = motion.find((q) => q.version === 'D' && q.id === 'archive')
const e = (id) => energy.find((q) => q.frequency === 1920 && q.version === 'D' && q.id === id)
const check = (name) => audio.checks.some((x) => x.name === name && x.ok)
const voices = audio.tie.counts
const ok = (x) => x.status === 'PASS'
const states = {}
function gate(key, pass) {
  states[key] = pass ? 'PASS' : 'FAIL'
}
assert.ok(
  [audio.hash, game.sha256, offline.hash, perf.sha, replay.sha256, hash('dist/Rope-04B.html')].every(
    (x) => x === sha,
  ),
  'Mixed HTML builds',
)
assert.equal(audio.demo.hash, hash('artifacts/Rope-04B-demo.wav'))
assert.ok(perf.valid && perf.data.every((x) => ['A', 'B', 'C'].every((k) => x[k].runs >= 5)))
assert.ok(motion.length === 28 && energy.length === 24 && curves.length === 16 && hands.length === 12)
assert.ok(audio.checks.length >= 20 && audio.checks.every((q) => q.ok))
gate('M01', read('factors').length >= 22 && read('slew').length === 6 && perf.data[1].C.pointerChange > 0)
gate(
  'M02',
  list.every((q) => q.mat.diameter === 0.012 && q.mat.mass === 0.122 * q.L0 && q.mat.revision === 401) &&
    read('screen').length === 18 &&
    read('guard').length === 9,
)
gate(
  'M03',
  list.length === 4 &&
    list.every((q) => q.loaded.error <= 0.05) &&
    atLimit('D') <= 0.003 &&
    atLimit('D') <= atLimit('A') / 4,
)
gate(
  'M04',
  proof.length === 2 && proof.every((q) => q.passage.status === 'PASS' && q.passage.opening > 0.012),
)
gate(
  'M05',
  list.every(
    (q) => q.settled > 0 && q.settled + 0.05 <= 1.5 && Math.abs(q.loaded.tension - q.N) <= q.N * 0.05,
  ),
)
gate(
  'M06',
  list.every((q) => Math.abs(q.residual) <= 0.0005 && q.peakV > 0 && q.peakK > 0),
)
gate(
  'M07',
  hand('D').compliance <= 0.75 * hand('A').compliance && hands.every((q) => q.maxForce <= 2.2 + 1e-10),
)
gate('M08', !pull.stop && pull.ticks === 9904 && pull.retries / pull.tries <= 0.0502)
gate(
  'E01',
  energy.every((q) => q.pass) &&
    ['A', 'D'].every(
      (v) =>
        new Set(energy.filter((q) => q.version === v && q.frequency === 1920).map((q) => q.id)).size === 9,
    ),
)
gate('E02', e('E09').relative != null && e('E09').relative < 0.05)
gate(
  'E03',
  energy.every((q) => Math.abs(q.discrepancy) <= 1e-9 && Math.abs(q.sum.closure) <= 1e-9),
)
gate('E04', e('E01').loss <= 0.1 && e('E02').loss <= 0.1 && e('E05').relative <= 0.2)
gate('E05', all.every((q) => q.excess <= q.limit) && perf.data.every((q) => q.C.safe))
gate('E06', all.every((q) => q.depth <= 0.0003) && perf.data.every((q) => q.C.depth <= 0.0003))
gate(
  'E07',
  all.every((q) => q.bound > 0 && q.travel <= 0.003),
)
gate(
  'E08',
  all.every(
    (q) => q.min > 0.0075 && !q.error && !q.stop && q.trace.every((row) => row.every(Number.isFinite)),
  ),
)
gate(
  'E09',
  motion.every(
    (q) => q.tries === q.ticks + q.retries && q.accepted >= q.ticks && q.recovered === q.affected,
  ) && read('recovery').every((q) => q.repeated > 0),
)
for (let i = 0; i < 7; i++) gate('A0' + (i + 1), check('all processes') && voices[i] > 0)
gate('A08', check('camera pan'))
gate('A09', voices[7] > 0 && voices[0] === 7 && audio.tie.max[2] > 0 && audio.tie.max[4] > 0)
gate('A10', check('idle') && check('steady load'))
gate(
  'A11',
  check('stereo PCM') &&
    check('reuse') &&
    perf.data.every((x) => x.C.maxVoices <= 24 && x.C.peak < 1) &&
    perf.long.audio.maxVoices <= 24,
)
gate('A12', ['pause', 'resume', 'blur', 'focus', 'reuse', 'menu', 'return to title'].every(check))
gate('A13', check('mute') && check('saved levels'))
gate('A14', check('offline') && audio.tie.loaded && ok(audio))
gate('A15', perf.tests.A15 && ok(tests.runs[1]))
for (let i = 1; i <= 6; i++) gate('P0' + i, perf.tests['P0' + i])
gate('R01', ok(tests.runs[0]) && old.length === 8 && old.every(ok))
gate('R02', ok(tests.runs[1]) && ok(audio))
gate('R03', replay.rows.length === 15 && replay.rows.every((q) => q.pass) && !replay.errors.length)
gate('R04', ok(offline) && !offline.external.length)
gate('R05', ok(game) && check('A/D reset') && check('mass in lab') && check('hidden'))
assert.equal(Object.keys(states).length, 43)
const failures = Object.keys(states).filter((k) => states[k] === 'FAIL')
const record = {
  sha,
  states,
  failures,
  manual: {
    'Physical Feel': 'BLOCKED · USER TEST REQUIRED',
    'Audio Quality': 'BLOCKED · USER TEST REQUIRED',
  },
}
writeFileSync('results/acceptance-04b.json', JSON.stringify(record, null, 2) + '\n')
console.log(Object.keys(states).length - failures.length, 'PASS, failures', failures)
if (failures.length) process.exitCode = 1
