import { bench, Manipulation, twoHands } from './manipulation.ts'
import { sceneC, type SelfScene } from './selfScenes.ts'
import type { Rope } from './model.ts'
import type { SelfContact } from './self.ts'

// State required to repeat one attempted outer step, including input slew.
// All XPBD multipliers are cold-started at a substep boundary.
export function capture(r: Rope, c: SelfContact, id: string) {
  const hand = c instanceof Manipulation ? c : null
  return {
    id,
    n: r.n,
    material: { ...r.mat },
    ticks: r.ticks,
    h: r.h,
    gravity: r.gravity,
    drag: r.drag,
    scale: c.scale,
    ...(r.mat.refineTicks ? { refinedUntil: c.refinedUntil } : {}),
    x: Array.from(r.x),
    v: Array.from(r.v),
    w: Array.from(r.w),
    force: Array.from(r.force),
    staticMu: c.staticMu,
    kineticMu: c.kineticMu,
    bench: hand
      ? {
          mode: hand.mode,
          floor: hand.floorEnabled,
          staticMu: hand.support.staticMu,
          kineticMu: hand.support.kineticMu,
          ...(twoHands(hand.mode) || hand.right
            ? {
                dual: {
                  generation: { ...hand.generation },
                  work: { ...hand.workByHand },
                  hands: [hand.grip, hand.right].map((g) => (g ? structuredClone(g) : null)),
                },
              }
            : {}),
          grip: hand.grip
            ? { u: hand.grip.u, target: hand.grip.target.slice(), goal: hand.grip.goal.slice() }
            : null,
        }
      : null,
  }
}
export function restore(data: ReturnType<typeof capture>) {
  const { n, bench: b } = data
  const { r, c } = b
    ? bench(b.mode, n, data.material)
    : sceneC(data.id as SelfScene, n, undefined, data.material)
  r.ticks = data.ticks
  r.h = data.h
  r.time = r.h * r.ticks
  r.gravity = data.gravity
  r.drag = data.drag
  for (const key of ['x', 'v', 'w', 'force'] as const) r[key].set(data[key])
  c.staticMu = data.staticMu
  c.kineticMu = data.kineticMu
  c.scale = data.scale
  c.refinedUntil = data.refinedUntil ?? 0
  if (c instanceof Manipulation && b) {
    c.floorEnabled = b.floor
    c.support.staticMu = b.staticMu
    c.support.kineticMu = b.kineticMu
    if (b.dual) {
      for (const hand of ['Left', 'Right'] as const) {
        const g = b.dual.hands[hand === 'Left' ? 0 : 1]
        if (g && c.grab(r, g.u, hand)) Object.assign(c.getGrip(hand)!, structuredClone(g))
      }
      c.generation = { ...b.dual.generation }
      c.workByHand = { ...b.dual.work }
      c.totalWork = c.workByHand.Left + c.workByHand.Right
    } else if (b.grip && c.grab(r, b.grip.u) && c.grip) {
      for (let j = 0; j < 3; j++) {
        c.grip.target[j] = b.grip.target[j]
        c.grip.goal[j] = b.grip.goal[j]
      }
    }
  }
  return { r, c }
}
