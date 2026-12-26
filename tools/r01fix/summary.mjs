import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const dir=process.env.ROPE_OUT||'results/R01-FIX/'
const read=name=>JSON.parse(readFileSync(dir+name+'.json','utf8'))
const mode=process.argv[2]||'local'
const files=mode==='local'?['A','B']:[mode]
const summary={mode,scenarios:{},issues:[],targetAccepted:false}
const runs=files.map(read)
const byId=new Map()
const digits=(n)=>Math.round(1e4*n)/1e4
const quantile=(a,f=.5)=>{
 const b=a.slice().sort((x,y)=>x-y),n=b.length
 if(!n||b.some(x=>!Number.isFinite(x)))throw Error('Invalid sample')
 return digits(f===.5&&n%2===0?(b[n/2-1]+b[n/2])/2:b[Math.ceil(n*f)-1])
}
for(const file of runs){
 assert.deepEqual(file.errors,[])
 if(mode==='pairs')assert.equal(file.runs.map(r=>r.v).join(''),'ABBAABBAAB')
 for(const run of file.runs){
   const v=run.v
   if(run.device.dpr!==1||run.device.buffer.join('x')!=='1366x768')summary.issues.push('viewport')
   for(const row of run.rows){
     assert.ok(row.audio&&row.duration>0&&row.last>row.first)
     const name=row.scenario===row.phase?row.scenario:row.scenario+'-'+row.phase
     // The final hash belongs to the full plan. Only the timed S10
     // workload can stop at a different tick across runs.
     const stateKey=row.scenario==='normal'?name+'-'+row.last:row.scenario
     if(byId.has(stateKey))assert.equal(byId.get(stateKey),row.finalState,stateKey)
     byId.set(stateKey,row.finalState)
     const set=summary.scenarios[name]??={A:[],B:[]}
     set[v].push({rate:row.rate,fps:row.medianFPS,p95:row.frame.p95,p99:row.frame.p99,slowest:row.slowestSecond,
       us:1000*row.solve/row.ticks,copyMs:row.copy,waitMs:row.send+row.back,ms:row.duration,
       accepted:row.accepted,retries:row.retries,packets:row.packets,solverShare:row.solve/row.duration,
       returnUs:1000*row.back/row.packets,sendUs:1000*row.send/row.packets,copyUs:1000*row.copy/row.packets,
       commitUs:1000*row.commit/row.packets,avgBatch:row.ticks/row.packets,
       packetsPerSecond:1000*row.packets/row.duration,busyFraction:row.busy/row.duration,
       betweenMs:(row.duration-row.busy-row.send-row.back-row.commit)/row.packets,
       drawMs:row.drawMs,heapAfterMiB:row.after.JSHeapUsedSize/1048576})
     if(name==='normal'){
       if(mode!=='quick')assert.ok(row.duration>=300000&&run.warmup>=30000)
       const raw=JSON.parse(readFileSync(dir+row.raw,'utf8'))
       const minutes=[]
       const offset=raw.samples.find(s=>s[1]>=row.first)[0]
       for(let start=0;start<row.duration-1000;start+=60000){
         const a=raw.samples.filter(s=>s[0]>=offset+start&&s[0]<offset+start+60000)
         if(a.length<2)continue
         const d=a.slice(1).map((r,i)=>r[0]-a[i][0])
         const heap=a.map(r=>r[3]/1048576)
         minutes.push({start,p95:quantile(d,.95),fps:1000/quantile(d),
           heapMin:Math.min(...heap),heapMax:Math.max(...heap),heapMedian:quantile(heap)})
       }
       const health=raw.health
       const prefix=raw.samples.filter(s=>s[1]>=480&&s[1]<=6200)
       const first=prefix[0][1],last=prefix.at(-1)[1]
       let t=0,ms=0
       for(const packet of raw.packets){
         t+=packet[8]
         if(t>last)break
         if(t>first)ms+=packet[0]
       }
       const afterWarmup={first,last,us:digits(ms*1000/(last-first)),
         p95:quantile(prefix.slice(1).map((s,i)=>s[0]-prefix[i][0]),.95)}
       ;(summary.drift??=[]).push({v,pair:run.pair,minutes,before:row.before,after:row.after,
         afterWarmup,healthFirst:health[0],healthLast:health.at(-1),peakSources:Math.max(...health.map(a=>a[5]))})
     }
   }
 }
}
for(const [name,q] of Object.entries(summary.scenarios)){
 for(const v of ['A','B']){
   const a=q[v]
   assert.equal(a.length,mode==='pairs'?5:1)
   q[v]=Object.fromEntries(Object.keys(a[0]).map(k=>[k,quantile(a.map(o=>o[k]))]))
   q[v].minRate=Math.min(...a.map(o=>o.rate))
   q[v].worstP95=Math.max(...a.map(o=>o.p95))
 }
 const target=name.endsWith('released')?.8:.95
 q.change=digits(q.B.rate-q.A.rate)
 q.threshold=target
 q.passes=q.B.rate>=target&&q.B.fps>=55&&q.B.p95<=1000*1.25/60
 if(!q.passes)summary.issues.push(name)
}
const w=read('worker')
assert.deepEqual(w.errors,[])
summary.worker={}
for(const v of ['A','B']){
 const a=w.runs.filter(r=>r.name==='S09'&&r.v===v&&r.j>0)
 assert.equal(a.length,3)
 const row=read((mode==='local'?v:mode)+'-pointer-'+v)
 assert.deepEqual(row.errors,[])
 const delays=row.rows[0].samples.map(s=>s[2])
 summary.worker[v]={bunch:quantile(a.map(q=>q.rate)),bunchUs:quantile(a.map(q=>q.ms*1000/q.ticks)),
   pointer:quantile(delays,.95),pointerSamples:delays.length}
}
if(summary.worker.B.bunch<.8)summary.issues.push('S09')
if(summary.worker.B.pointer>50)summary.issues.push('pointer')
summary.note='Diagnostic only. Check hardware, sustained results, parity and human acceptance separately.'
writeFileSync(dir+'summary.json',JSON.stringify(summary,null,2))
console.log('Saved',dir+'summary.json',summary.issues)
