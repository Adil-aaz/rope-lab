import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Pairs} from '../src/physics/pairs.ts'
import {Pair} from '../src/physics/self.ts'
import {Rope} from '../src/physics/model.ts'
import {bench} from '../src/physics/manipulation.ts'
import {workshopMaterial} from '../src/physics/materials.ts'
import {Session,checkpoint} from '../src/physics/session.ts'

test('FIX-03: swept BVH agrees with exhaustive boxes after motion and restoration',()=>{
  const n=96, old=new Float64Array((n+1)*3),x=old.slice(),d=.012
  const tree=new Pairs(n,.015,d)
  for(let step=0;step<6;step++){
    for(let j=0;j<x.length;j++)x[j]=.02*Math.sin(2*j+step*.8)+.035*Math.sin(.1*j)
    if(step===4)x.set(old)
    const found=tree.find(old,x,d).slice().sort((a,b)=>a-b)
    const boxes=Array.from({length:n},(_,i)=>[0,1,2].map(k=>{
      const j=3*i+k,values=[old[j],old[j+3],x[j],x[j+3]]
      return [Math.min(...values),Math.max(...values)]
    }))
    const expected=[]
    for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
      if(boxes[i].every(([a,b],k)=>a-boxes[j][k][1]<=d&&boxes[j][k][0]-b<=d))expected.push(i*n+j)
    }
    assert.deepEqual(found,expected)
    old.set(x)
  }
})
test('FIX-03: four weighted writes retain original order, pinned vertices and sign',()=>{
  const r=new Rope(96,'XPBD-block',workshopMaterial())
  const f=new Pair(),v=[.0005,-.00012,.000028]
  r.pin(8)
  for(const s of [0,.125,.721,1])for(const t of [0,.5,.9,1]){
    f.i=7;f.j=69;f.s=s;f.t=t
    const x=r.x.slice()
    for(let k=0;k<4;k++){
      const a=k<2?f.i+k:f.j+k-2
      const b=r.w[a]*[1-s,s,t-1,-t][k]
      for(let h=0;h<3;h++)x[3*a+h]+=b*v[h]
    }
    f.apply(r,v[0],v[1],v[2])
    assert.deepEqual(r.x,x)
  }
})
test('FIX-04: a restored dual session rebinds indices, support and active contacts',()=>{
  const {r,c}=bench('dual',96,workshopMaterial())
  c.grab(r,20,'Left')
  c.move([0,.065,.02],'Left')
  for(let i=0;i<420;i++)c.advance(r)
  const other=new Session(structuredClone(checkpoint(r,c,1)))
  for(let i=0;i<160;i++){
    c.advance(r)
    other.c.advance(other.r)
    assert.deepEqual(other.r.x,r.x)
    assert.deepEqual(other.r.v,r.v)
    assert.equal(other.c.support.D,c.support.D)
    assert.deepEqual(other.c.active.map(p=>[p.i,p.j,p.lambda]),c.active.map(p=>[p.i,p.j,p.lambda]))
  }
})
