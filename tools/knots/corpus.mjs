import { sweep } from './sweep.mjs'
import { K01, K02 } from './plans.mjs'
// Predefined physical trials, independent of the validator. Labels are assigned separately.
const plans = []
for (const [name, base] of Object.entries({ K01, K02 })) {
  for (let i = 0; i < 16; i++) {
    const p = structuredClone(base),
      a = i % 2 ? 1 : -1
    p[0][2] += a * (i % 4) * 0.3
    p[3][2] += ((i * 7) % 17) - 8
    p[3][4] += (i % 7) - 3
    p[3][0] += i * 19
    p[4][0] += 107 + i * 7
    const j = name === 'K01' ? 6 : 11
    p[j][2] += (((i * 3) % 5) - 2) * 0.38
    p[j + 1][3] += (i % 6) - 3
    p[j + 1][4] += (i % 9) - 4
    p[j + 2][0] += 70 + 5 * i
    p[j + 3][2] += i - 8
    p.at(-2)[2] += a * (i * 6 - 33)
    const left = name === 'K01' ? -4 : -3
    p.at(left)[2] += i * 4 - 30
    p.at(left)[0] += i * 13
    p.at(-1)[0] += i * 11
    plans.push({
      tag: name + '-' + i,
      angle: (i - 8) * 0.092,
      mirror: i % 3 ? 1 : -1,
      dx: i * 9 - 61,
      dz: ((i % 5) - 2) * 17,
      p,
    })
  }
}
for (let i = 0; i < 2; i++) {
  const base = structuredClone(i ? K02 : K01)
  const neg = (tag, p, bundle = false) => plans.push({ tag: tag + '-' + i, p, mirror: i ? -1 : 1, bundle })
  neg('loop', [...base.slice(0, 5), [860, 'X']])
  neg(
    'bundle',
    [
      [90, '-'],
      [770 + i * 280, '-'],
    ],
    true,
  )
  neg('unfinished', [...base.slice(0, i ? 9 : 10), [780, '-']])
  neg('wrong-cross', [...base.slice(0, 2), [1170, 'R', -263, 6, 63], [850, 'X']])
  const miss = structuredClone(base)
  for (const j of i ? [9, 13, 14] : [8, 9, 10]) miss[j][4] = -320
  neg('wrong-pass', miss)
  neg('undone', [
    ...base.slice(0, 5),
    [1170, 'R', -280, 105, 75],
    [1650, 'R', 230, 105, 270],
    [1160, 'L', -450, 6, 235],
    [970, 'X'],
  ])
}
await sweep('holdout', plans)
