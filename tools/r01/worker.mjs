// Control the duration of a job, never the physics dt. This is a separate
// test-only bundle, with one job in flight and no WebGL or DOM observer.
import { rolldown } from 'rolldown'
import { chromium } from 'playwright-core'
import { readFileSync,writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const build=await rolldown({input:'src/solver.worker.ts'})
const {output}=await build.generate({format:'iife'})
await build.close()
const original=output[0].code
const code=original.replace(/data\.count,\s*10,/, 'data.count, data.budget,')
assert.notEqual(code,original)
const file='results/R01/worker.json'
const read=q=>JSON.parse(readFileSync('results/'+q+'.json'))
const logs={K01:read('04D/K01'),K02:read('04D/K02'),bunch:read('R01/random-bunch')[0].log}
const rows=[]
if(process.argv.includes('--build-only'))process.exit(0)
const b=await chromium.launch({channel:'msedge',headless:true})
try{
 const p=await b.newPage({offline:true})
 await p.evaluate(code=>{
   const blob=new Blob([code],{type:'application/javascript'})
   window.worker=new Worker(URL.createObjectURL(blob))
 },code)
 for(const [id,log] of Object.entries(logs)){
   let expected
   for(const budget of [10,4,6,10]){
     const {raw,bytes,ms}=await p.evaluate(async ({log,budget})=>{
       const raw=[],stats={lost:0,D:0,maxDepth:0,slideLoss:0,peakSpeed:0,peakStrain:0,totalWork:0}
       let t=0,i=-1,last
       const start=performance.now()
       while(t<log.end){
         if(log.events[i+1]?.tick===t)i++
         const input=log.events[i].input
         const count=Math.min(96,(log.events[i+1]?.tick??log.end)-t)
         const job={input,count,budget,seq:raw.length,graph:false,sound:true}
         if(!t)job.init={state:log.initial,serial:0,stats}
         const sent=performance.now()+performance.timeOrigin
         const d=await new Promise((ok,bad)=>{
           worker.onmessage=e=>ok(e.data)
           worker.onerror=e=>bad(Error(e.message))
           worker.postMessage(job)
         })
         const arrival=performance.now()+performance.timeOrigin
         if(d.error||d.start!==t||d.rope.ticks<=t)throw Error(d.error||'Bad time')
         raw.push([d.start,d.rope.ticks,d.ms,d.received-sent,d.ready-d.received,d.copied,arrival-d.ready,d.rejections.length,d.pairs,d.surfaces,d.extra])
         last=d.rope
         t=d.rope.ticks
       }
       return {raw,ms:performance.now()-start,bytes:[...new Uint8Array(last.x.buffer),...new Uint8Array(last.v.buffer)]}
     },{log,budget})
     const hash=createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
     expected??=hash
     assert.equal(hash,expected)
     if(id!=='bunch')assert.equal(hash,read('R01/baseline').rows.find(r=>r.id===id&&r.phase==='released').hash)
     const total=i=>raw.reduce((s,a)=>s+a[i],0)
     const row={id,budget,hash,ms,rate:log.end/1.92/ms,packets:raw.length,solve:total(2),send:total(3),busy:total(4),copy:total(5),back:total(6),retries:total(7),raw}
     rows.push(row)
     console.log(id,budget,row.rate.toFixed(3),row.packets,row.retries)
     writeFileSync(file,JSON.stringify(rows))
   }
 }
}finally{await b.close()}
