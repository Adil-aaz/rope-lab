// Delay in ticks after a grab (one material coordinate), release (no
// arguments) or world goal (millimetres). Never loaded by the simulator.
export const loop = [
  [10, 'L', 21],
  [240, 'L', -405, 28, 0],
  [5, 'R', 78],
  [720, 'R', 180, 18, -230],
  [620, 'R', -180, 30, -355],
  [600, 'R', -484, 40, -170],
  [620, 'R', -510, 35, 110],
  [360, 'L', -405, 6, 0],
  [1, 'R'],
  [1, 'R', 96],
  [630, 'R', -490, 80, 235],
  [480, 'R', -270, 38, 180],
  [1, 'L'],
  [5, 'L', 31],
  [200, 'L', -266, 82, 18],
  [250, 'R', -307, 19, 62],
  [260, 'R', -319, 19, -47],
  [240, 'R', -319, 104, -47],
  [180, 'R', -344, 169, -72],
]
export function compile(plan) {
  let tick = 0
  const commands = plan.map(([wait, id, ...values]) => {
    const hand = id === 'L' ? 'Left' : 'Right'
    const command = {
      tick,
      hand,
      ...(!values.length
        ? { release: true }
        : values.length === 1
          ? { u: values[0] }
          : { goal: values.map((v) => v / 1000) }),
    }
    tick += wait
    return command
  })
  return { commands, end: tick }
}
export const dual = [
  [80, 'L', 0],
  [120, 'R', 96],
  [360, 'L', -710, 104, 0],
  [360, 'R', 710, 104, 0],
  [480, 'L', -755, 110, 0],
  [480, 'R', 755, 110, 0],
  [480, 'R'],
  [180, 'R', 60],
  [360, 'R', 135, 145, 65],
  [300, 'L'],
  [100, 'R'],
]
export function motion(count, side = 'R') {
  return Array.from({ length: count }, (_, i) => [
    110,
    side,
    695 + 13 * Math.cos(i * 0.19),
    90 + 50 * Math.sin(i * 0.17),
    85 * Math.cos(i * 0.16),
  ])
}
const hold = [
  [48, 'L', 0],
  [48, 'R', 96],
  [250, 'L', -712, 70, 0],
  [250, 'R', 712, 70, 0],
]
export function scenario(id) {
  switch (id) {
    case 1:
      return compile([[96, 'L', 96], ...motion(54, 'L')])
    case 2:
      return { ...compile(hold), end: 4096 }
    case 3:
      return compile([...hold, ...motion(36)])
    case 4:
      return compile([
        ...hold,
        ...Array.from({ length: 32 }, (_, i) => [
          120,
          i % 2 ? 'R' : 'L',
          (i % 2 ? 1 : -1) * (730 + 12 * Math.sin(0.19 * i)),
          85,
          0,
        ]),
      ])
    case 5:
      return compile(loop.slice(0, 12))
    case 6:
      return compile(loop)
    case 7:
      return compile([...hold, ...motion(36)])
    case 8:
      return compile([...hold, ...motion(1200)])
    case 9:
      return { commands: [], end: 3840 }
  }
}
