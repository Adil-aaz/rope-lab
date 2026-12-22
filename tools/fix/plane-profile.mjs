import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { install } from './wasm.mjs'
import { restore } from '../../src/physics/replay.ts'
import { Contact } from '../../src/physics/contact.ts'
import { cycle } from '../../src/physics/bundle.ts'
import { digest } from './trace.mjs'
const { state } = JSON.parse(readFileSync('results/fixtures-fix.json')).find((x) => x.id === 6)
const { r, c } = restore(state)
const frames = []
const js = Contact.prototype.plane
c.support.plane = function (r, rad, final) {
  const saved = {
    x: r.x.slice(),
    old: r.old.slice(),
    b: this.budgets.slice(),
    t: this.tangents.slice(),
    rad,
    final,
    positive: this.positive,
    D: this.D,
  }
  js.call(this, r, rad, final)
  frames.push({ ...saved, hash: digest(r.x, this.budgets, this.tangents), work: this.D, load: this.load })
}
r.force[3 * r.n] = -cycle(r.time)
c.advance(r)
assert.equal(frames.length, 20)
const undo = install(Contact, readFileSync('tools/fix/plane.wasm'))
const wasm = Contact.prototype.plane
const s = new Contact(r.n, { kind: 'floor' }, c.support.staticMu, c.support.kineticMu)
function run(fn, n) {
  const start = performance.now()
  for (let loop = 0; loop < n; loop++)
    for (const f of frames) {
      s.clear()
      r.x.set(f.x)
      r.old.set(f.old)
      s.budgets.set(f.b)
      s.tangents.set(f.t)
      s.D = f.D
      s.positive = f.positive
      fn.call(s, r, f.rad, f.final)
      if (n === 1) {
        assert.equal(digest(r.x, s.budgets, s.tangents), f.hash)
        assert.equal(s.D, f.work)
        assert.equal(s.load, f.load)
      }
    }
  return performance.now() - start
}
try {
  for (const fn of [js, wasm]) {
    run(fn, 1)
    run(fn, 50)
  }
  const report = {
    node: process.version,
    n: r.n,
    tick: state.ticks,
    passes: frames.length,
    calls: 2000,
    rows: [],
    stats: {},
  }
  for (const v of 'BCCB'.repeat(3)) report.rows.push({ v, ms: run(v === 'B' ? js : wasm, 100) })
  for (const v of 'BC') {
    const x = report.rows
      .filter((q) => q.v === v)
      .map((q) => q.ms)
      .sort((a, b) => a - b)
    report.stats[v] = { min: x[0], median: (x[2] + x[3]) / 2, p95: x[5], max: x[5] }
  }
  writeFileSync('results/plane-profile-fix.json', JSON.stringify(report, null, 2) + '\n')
  console.log(report.stats)
} finally {
  undo()
}
