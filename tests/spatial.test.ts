import test from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, PerspectiveCamera, Vector2 } from 'three'
import { bench } from '../src/physics/manipulation.ts'
import { workshopMaterial } from '../src/physics/materials.ts'
import { clearance, heightMM, keepGrip, layersAt, liftDelta, TableDrag } from '../src/game/spatial.ts'

test('C releases only a free pull, B parks both grips', () => {
  for (const existing of [false,true]) for (const latched of [false,true]) {
    assert.ok(keepGrip('rings',existing,true,latched))
    assert.ok(keepGrip('hybrid',existing,false,latched))
    assert.equal(keepGrip('hybrid',existing,true,latched), existing || latched)
  }
})
test('lift uses wheel units, precision and gain, meter uses bottom of rope', () => {
  for (const [dy,mode] of [[-100,0],[-3,1],[-1,2]]) {
    assert.equal(liftDelta(dy,mode,false,1),0.006)
    assert.ok(Math.abs(liftDelta(-dy,mode,true,2)+0.0024)<1e-12)
  }
  assert.equal(heightMM(0.006,0.012),0)
  assert.equal(heightMM(0.025,0.012),19)
  assert.equal(heightMM(0.005,0.012),0)
})
for (const lens of [new PerspectiveCamera(50,1.5,.001,8),new OrthographicCamera(-1,1,.6,-.6,.001,8)]) {
  test(lens.type + ' preserves offset and keeps world lift independent from lateral drag', () => {
    lens.position.set(-.2,1.6,1)
    lens.lookAt(0,0,0)
    lens.updateMatrixWorld()
    const p = new Vector2(.15,.1)
    const d = new TableDrag(lens,p,[.05,.02,.1])
    d.goal.y += .12
    d.move(lens,p)
    assert.ok(Math.abs(d.goal.x-.05)<1e-12 && Math.abs(d.goal.z-.1)<1e-12)
    d.move(lens,new Vector2(.2,.1))
    assert.ok(d.goal.x>.05 && Math.abs(d.goal.y-.14)<1e-12)
  })
}
test('separation and occlusion on two non-adjacent runs, without mutating positions', () => {
  const {r} = bench('dual',96,workshopMaterial())
  for (let i=0;i<=96;i++) {
    const top=i>48, t=(i-(top?72:24))*.02
    r.x.set(top?[0,.036,t]:[t,.006,0],3*i)
  }
  const before = r.x.slice()
  const camera = new OrthographicCamera(-1,1,1,-1,.001,4)
  camera.position.set(0,2,0)
  camera.up.set(0,0,-1)
  camera.lookAt(0,0,0)
  camera.updateMatrixWorld()
  assert.deepEqual(layersAt(camera,r,new Vector2()).map(q=>Math.round(q.u)),[72,24])
  assert.equal(clearance(r,72)?.above,true)
  assert.equal(clearance(r,24)?.above,false)
  assert.equal(clearance(r,24)?.margin,Math.round(30-r.mat.diameter*1000))
  assert.equal(clearance(r,95),null)
  assert.deepEqual(r.x,before)
})
