import { writeFileSync } from 'node:fs'
import * as t from './checks03b.mjs'
const report = {}
function record(name, entry) {
  report[name] = entry
  console.log(name, entry.pass, entry.error ?? '')
  writeFileSync('results/contact-03b.json', JSON.stringify(report, null, 2) + '\n')
}
for (const [key, f] of Object.entries({
  T01: t.drop,
  T02: t.threshold,
  T03: t.kinetic,
  T04: t.branches,
  T05: t.slide,
  T06: t.many,
})) {
  record(key, f())
}
record('T08', t.tighten())
const floor = t.tension(),
  many = t.many(true)
record('T10', { floor, many, pass: floor.pass && many.pass })
const runs = [96, 192, 384].map((n) => t.tighten(n, true))
record('T07', { runs, pass: runs.every((r) => r.pass) })
const energies = [report.T03, report.T06, ...runs, report.T08].map((r) => r.energy)
const closure = energies[0].balance + energies[0].surface
record('T09', {
  closure,
  pass:
    energies.every((e) => e.pass) &&
    Math.abs(closure) <= 0.001 &&
    runs.every((r) => !r.error) &&
    !report.T08.error,
})
record('extended', {
  hold: t.tighten(96, false, [0.4, 0.3], 10),
  bend: [0.00005, 0.0002].map((EI) => t.tighten(96, false, [0.4, 0.3], 5, EI)),
  selfOnly: [
    [0, 0],
    [0.2, 0.15],
    [0.65, 0.5],
  ].map((mu) => t.tighten(96, false, mu)),
})
