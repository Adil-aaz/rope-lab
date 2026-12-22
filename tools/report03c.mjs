import { writeFileSync, readFileSync } from 'node:fs'
import { compression } from './bundle03c.mjs'
const load = (name) => JSON.parse(readFileSync('results/' + name + '-03c.json', 'utf8'))
const [m1, m2, m3, m4, stack, smooth, cycle, rest, triple, original, unforced] = [
  'M01',
  'M02',
  'M03',
  'M04',
  'stack',
  'smooth',
  'cycle',
  'rest',
  'triple',
  'original',
  'unforced',
].map(load)
const five = compression(5)
const alternate = ['Standard', 'Stiff'].map((name) => ({ name, ...compression(2, false, 96, name) }))
const status = (pass) => (pass ? 'PASS' : 'FAIL')
const energy = [...m3.runs, stack, five]
const report = {
  M01: status(m1.pass),
  M02: status(m2.pass),
  M03: status(m3.pass),
  M04: status(m4.pass),
  M05: status(stack.pass && triple.pass),
  M06: status(five.tighten && smooth.safe && !smooth.error && smooth.energy.self === 0),
  M07: status(five.release),
  M08: 'BLOCKED',
  M09: status(energy.every((q) => !q.error && q.energy.pass)),
  M10: status(cycle.hold && rest.pass && original.pass && unforced.pass),
}
const check = {
  report,
  five,
  alternate,
  section: {
    reason: 'No material directors, section strain energy or contact area in the centreline state.',
    diameters: [load('thin'), stack, load('thick')].map((q) => ({
      diameter: q.diameter,
      pairs: q.peakPairs,
      normal: q.peakLoad,
      depth: q.depth,
    })),
  },
}
console.log(
  report,
  alternate.map((q) => [q.name, q.error, q.tighten]),
)
writeFileSync('results/acceptance-03c.json', JSON.stringify(check, null, 2) + '\n')
