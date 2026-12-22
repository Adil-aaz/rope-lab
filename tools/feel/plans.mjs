import { loop, compile, scenario } from '../dual/plans.mjs'
export { loop, compile, scenario }
export const spread = [
  [1, 'L', 0],
  [1, 'R', 96],
  [0, 'L', -755, 70, 0],
  [480, 'R', 755, 70, 0],
]
export const pull = [
  ...loop,
  [50, 'L'],
  [50, 'R'],
  [25, 'L', 0],
  [36, 'R', 96],
  [760, 'L', -640, 54, 20],
  [1050, 'R', 620, 62, -30],
  [1060, 'L', -810, 90, 100],
  [780, 'R', 820, 65, -70],
]
export const loosen = [
  ...pull,
  [0, 'L', -425, 100, 70],
  [620, 'R', 435, 75, -20],
  [80, 'L'],
  [50, 'R'],
  [50, 'R', 91],
  [290, 'R', 370, 120, 90],
  [400, 'R'],
]
export const archive = [...pull, [30, 'L'], [640, 'R']]
export const gradual = [
  ...spread,
  ...Array.from({ length: 24 }, (_, i) => [
    [0, 'L', -755 + 1.6 * i, 70 - 2 * i, 0],
    [50, 'R', 755 - 1.6 * i, 70 - 2 * i, 0],
  ]).flat(),
]
export const tasks = {
  spread,
  releaseOne: [...spread, [480, 'L']],
  releaseBoth: [...spread, [0, 'L'], [480, 'R']],
  gradual,
  loop: loop.slice(0, 12),
  pass: loop,
  archive,
  loosen,
  sag: [
    [10, 'L', 0],
    [10, 'R', 96],
    [0, 'L', -637, 330, 0],
    [1900, 'R', 637, 330, 0],
  ],
  lift: [
    [20, 'L', 0],
    [900, 'L', -445, 415, 25],
    [1100, 'L'],
  ],
  U: [
    [20, 'L', 0],
    [20, 'R', 96],
    [0, 'L', -200, 48, 270],
    [1200, 'R', 200, 48, 270],
  ],
  cross: [
    [45, 'L', 18],
    [50, 'R', 76],
    [900, 'L', 150, 90, -80],
    [870, 'R', -180, 60, -140],
  ],
  turns: [],
  tension: [],
}
export function apply(c, r, cmd) {
  const { hand, u, goal, release } = cmd
  if (release) c.release(hand)
  if (u !== undefined && !c.grab(r, u, hand)) throw Error('Missed physical grip')
  if (goal) c.move(goal, hand)
}
export function trial(id) {
  if (id === 'M06') return { commands: [], end: 3840 }
  if (id === 'tension') return compile([...spread, [700, 'R', 800, 95, 0], [520, 'L', -785, 100, 0]])
  if (id === 'pull' || id === 'loosen') return compile(id === 'pull' ? archive : loosen)
  return scenario(Number(id))
}
