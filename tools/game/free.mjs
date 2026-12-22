// Additional free-form manipulation under the same slew, force and rollback
// limits as the game. No particle coordinates are assigned by this test.
import { writeFileSync } from 'node:fs'
import { bench } from '../../src/physics/manipulation.ts'
import { controls, actions, replay } from '../../src/physics/session.ts'
import { capture } from '../../src/physics/replay.ts'
import { loop } from '../dual/plans.mjs'
import assert from 'node:assert/strict'
const output = []
function attempt(id, scene, plan) {
  const { r, c } = bench(scene)
  const recording = { initial: capture(r, c, scene), events: [], end: 0 }
  let accepted = 0,
    postTicks = 0,
    selfTicks = 0,
    stop = null
  for (const [wait, side, ...p] of plan) {
    const hand = side === 'L' ? 'Left' : 'Right'
    if (!p.length) c.release(hand)
    else if (p.length === 1) assert.ok(c.grab(r, p[0], hand))
    else
      c.move(
        p.map((a) => a / 1000),
        hand,
      )
    const input = controls(r, c, null, c.generation.Left)
    recording.events.push({ tick: r.ticks, actions: actions(recording.events.at(-1)?.input, input), input })
    try {
      for (let i = 0; i < wait; i++) {
        c.advance(r)
        accepted += c.substeps
        postTicks += Number(c.cylinder?.count > 0)
        selfTicks += Number(c.count > 0)
      }
    } catch (e) {
      stop = String(e)
      break
    }
  }
  recording.end = r.ticks
  const repeated = replay(recording)
  assert.deepEqual(repeated.r.x, r.x)
  assert.deepEqual(repeated.r.v, r.v)
  assert.equal(repeated.c.retries, c.retries)
  const attempts = r.ticks + c.retries
  const row = {
    id,
    scene,
    replayMatches: true,
    ticks: r.ticks,
    seconds: r.time,
    accepted,
    attempts,
    rejections: c.retries,
    fraction: c.retries / attempts,
    perSimSecond: c.retries / r.time,
    rejectedWorkSubsteps: c.rejections.reduce((n, q) => n + q.substep, 0),
    reasons: {},
    peakStrain: c.peakStrain,
    peakDepth: c.maxDepth,
    postTicks,
    selfTicks,
    stop,
  }
  for (const e of c.rejections) row.reasons[e.reason] = (row.reasons[e.reason] ?? 0) + 1
  console.log(row.id, attempts, c.retries, row.seconds, row.stop)
  output.push({ ...row, recording })
}
attempt('cross and regrip', 'dual', [
  [95, 'L', 19],
  [70, 'R', 78],
  [600, 'L', -120, 75, 140],
  [630, 'R', -170, 144, -80],
  [600, 'L', 130, 35, -30],
  [610, 'R', -350, 18, 145],
  [100, 'R'],
  [36, 'R', 93],
  [530, 'R', -110, 112, 250],
  [525, 'R', -120, 20, -180],
  [20, 'L'],
  [820, 'R'],
])
attempt('pull after passage', 'dual', [
  ...loop,
  [50, 'L'],
  [50, 'R'],
  [25, 'L', 0],
  [36, 'R', 96],
  [760, 'L', -640, 54, 20],
  [1050, 'R', 620, 62, -30],
  [1060, 'L', -810, 90, 100],
  [780, 'R', 820, 65, -70],
  [30, 'L'],
  [640, 'R'],
])
attempt('around post', 'bollard', [
  [40, 'L', 12],
  [60, 'R', 84],
  [960, 'L', -325, 34, -270],
  [910, 'R', 310, 30, -290],
  [1120, 'R', -120, 27, -250],
  [750, 'L', 163, 88, -256],
  [1180, 'R', -190, 15, 90],
  [40, 'R'],
  [820, 'L'],
])
writeFileSync('results/free-04a.json', JSON.stringify(output, null, 2) + '\n')
