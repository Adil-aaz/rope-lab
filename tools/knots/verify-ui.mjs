import { readFileSync, writeFileSync } from 'node:fs'
import { replay } from '../../src/physics/session.ts'
import { classify, crossings } from '../../src/lessons/validator.ts'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const dir = 'results/04D/'
const get = (f) => JSON.parse(readFileSync(dir + f + '.json', 'utf8'))
const hash = createHash('sha256').update(readFileSync('artifacts/Rope-04D.html')).digest('hex')
const browser = get('browser'),
  controls = get('controls')
for (const r of [browser, controls]) {
  assert.equal(r.sha256, hash)
  assert.deepEqual(r.errors, [])
  assert.deepEqual(r.requests, [])
}
assert.deepEqual(controls.checkpoint.before, controls.checkpoint.after)
assert.equal(controls.ghost.a, controls.ghost.b)
assert.equal(controls.ghost.complete, false)
assert.equal(controls.restarts.length, 14)
assert.ok(controls.debug.includes('04D'))
assert.deepEqual(controls.free.mission, null)
assert.equal(controls.practice.help, 0)
const reports = []
for (const { id, final, events, audio } of browser.runs) {
  const k = id === 'solo' ? 'K01' : id,
    log = get('mouse-' + id)
  assert.equal(crossings(log.initial.x).length, 0)
  assert.equal(final.complete, true)
  if (id === 'solo') {
    assert.equal(final.help, 0)
    assert.equal(final.rank, 3)
  } else {
    assert.equal(final.step, final.total)
    assert.ok(audio.loaded && audio.enabled && audio.peak > 0)
  }
  const { r, c } = replay(log)
  const verdict = classify(r.x, k)
  const row = {
    id,
    commands: log.events.length,
    ticks: r.ticks,
    released: !c.grip && !c.right,
    retries: c.retries,
    strain: c.peakStrain,
    verdict,
  }
  reports.push(row)
  console.log(id, verdict.status, row.ticks, row.retries)
  assert.ok(row.released)
  assert.equal(verdict.status, 'CORRECT')
}
writeFileSync(dir + 'verified-ui.json', JSON.stringify({ hash, reports }, null, 2))
