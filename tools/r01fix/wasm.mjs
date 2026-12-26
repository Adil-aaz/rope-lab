// Isolated closest-point experiment, not loaded by the production game.
import {readFileSync} from 'node:fs'
import {variant,save,logs,hash,stats} from './lab.mjs'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const results={builds:{},rows:[]}
const implementations={}
const here='tools/r01fix/'
for(const v of ['A','B','C','D']){
  const lib=await variant('wasm'+v,v==='A')
  implementations[v]=lib
  if(v==='A'||v==='B')continue
  const bytes=readFileSync(here+v+'.wasm')
  const start=performance.now()
  const {instance}=await WebAssembly.instantiate(bytes)
  const {ptr,memory,measure}=instance.exports
  const answer=new Float64Array(memory.buffer,ptr(),6)
  const startupMs=performance.now()-start
  results.builds[v]={startupMs,bytes:bytes.length,memory:memory.buffer.byteLength}
  lib.Closest.prototype.measure=function(x,i,j){
    const a=3*i,b=3*j
    measure(x[a],x[a+1],x[a+2],x[a+3],x[a+4],x[a+5],x[b],x[b+1],x[b+2],x[b+3],x[b+4],x[b+5])
    this.s=answer[0];this.t=answer[1];this.nx=answer[2];this.ny=answer[3];this.nz=answer[4]
    return this.d=answer[5]
  }
}
const b=await chromium.launch({channel:'msedge',headless:true})
try{
  const p=await b.newPage({offline:true})
  for(const v of ['C','D']){
    const bytes=readFileSync(here+v+'.wasm')
    results.builds[v].edge=await p.evaluate(async data=>{
      const {instance}=await WebAssembly.instantiate(Uint8Array.from(data))
      instance.exports.measure(0,0,0,1,0,0,0,1,0,1,1,0)
      return new Float64Array(instance.exports.memory.buffer,instance.exports.ptr(),6)[5]===1
    },Array.from(bytes))
  }
}finally{await b.close()}
const expected={}
for(const [j,order] of ['ABCD','DCBA','BADC','CDAB'].entries()){
  for(const v of order){
    for(const id of ['S09','K02']){
      const log=logs[id],start=performance.now()
      const {r,c}=implementations[v].replay(log)
      const ms=performance.now()-start
      const signature=hash(r)+JSON.stringify([c.retries,c.refinements,c.totalWork,c.D,c.support.D,c.maxDepth,c.count,c.active.map(f=>[f.i,f.j,f.d,f.lambda])])
      expected[id]??=signature
      const identical=signature===expected[id]
      results.rows.push({v,id,j,warmup:!j,ms,identical,hash:hash(r)})
      save('wasm',results)
      assert.ok(identical)
    }
  }
}
for(const id of ['S09','K02'])for(const v of 'ABCD'){
  const q=stats(results.rows.filter(x=>x.id===id&&x.j&&x.v===v).map(x=>x.ms))
  console.log(id,v,Math.round(q.median))
}
