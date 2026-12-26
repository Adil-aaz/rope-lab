// Bound serialization and transfer costs separately from worker scheduling.
// Measure actual shipped payloads in a short, independent diagnostic window.
import {chromium} from 'playwright-core'
import {pathToFileURL} from 'node:url'
import {compile} from '../dual/plans.mjs'
import {K01} from '../knots/plans.mjs'
import {save,stats} from './lab.mjs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'msedge',headless:true})
const report={edge:browser.version(),errors:[],rows:[]}
try {
 for(const file of ['artifacts/R01/Rope-R01.html','artifacts/R01-FIX/Rope-R01-FIX.html']){
   const p=await browser.newPage({offline:true,viewport:{width:1366,height:768}})
   p.on('pageerror',e=>report.errors.push(e.message))
   await p.addInitScript(()=>{
     const send=Worker.prototype.postMessage
     const inflight=new Set(),all=new Set()
     window.ipc={durations:[],peak:0,includingCancelled:0,order:[]}
     window.Worker=class extends Worker {
       constructor(...options){
         super(...options)
         // Install at construction. A listener installed by the first send
         // can run after the application has already dispatched the next job.
         this.addEventListener('message',({data})=>{
           if(!data.rope)return
           const q=window.ipc
           if(q.order.length<30)q.order.push(['receive',data.seq])
           inflight.delete(data.seq)
           all.delete(data.seq)
           if(q.input&&data.grip&&data.right&&!q.reply)q.reply=structuredClone(data)
         })
       }
     }
     Worker.prototype.postMessage=function(msg,...args){
       const q=window.ipc
       if(!msg.input)return send.call(this,msg,...args)
       if(q.order.length<30)q.order.push(['send',msg.seq,!!msg.init])
       if(msg.init&&!q.init)q.init=structuredClone(msg)
       if(msg.input.grip&&msg.input.dual?.right&&!q.input)q.input=structuredClone(msg)
       if(msg.init)inflight.clear()
       inflight.add(msg.seq)
       all.add(msg.seq)
       q.peak=Math.max(q.peak,inflight.size)
       q.includingCancelled=Math.max(q.includingCancelled,all.size)
       const t=performance.now()
       const result=send.call(this,msg,...args)
       if(!msg.init)q.durations.push(performance.now()-t)
       return result
     }
   })
   await p.goto(pathToFileURL(file).href+'?test&inspect')
   await p.click('#train');await p.click('#K01')
   await p.waitForFunction(()=>ropeTiming().ticks>=500&&ropeAudio().enabled)
   const plan=compile(K01.slice(0,9))
   const cdp=await p.context().newCDPSession(p)
   const gc=[]
   cdp.on('Tracing.dataCollected',({value})=>{
     for(const e of value)if(['MinorGC','MajorGC'].includes(e.name)&&e.ph==='X')
       gc.push({type:e.name,ms:e.dur/1000})
   })
   await cdp.send('Tracing.start',{categories:'devtools.timeline',transferMode:'ReportEvents'})
   await p.evaluate(q=>{
     Object.assign(ipc,{durations:[],peak:0,includingCancelled:0,order:[]})
     ropeQueue(q.commands,q.end)
   },plan)
   await p.waitForFunction(end=>ropeTiming().ticks===end,plan.end)
   const complete=new Promise(ok=>cdp.once('Tracing.tracingComplete',ok))
   await cdp.send('Tracing.end')
   await complete
   await cdp.detach()
   const metrics=await p.evaluate(async()=>{
     const {input,reply,init,peak,durations}=ipc
     if(!input||!reply||!init)throw Error('Missing packet '+[!!input,!!reply,!!init])
     const size=v=>new TextEncoder().encode(JSON.stringify(v)).length
     const buffers=r=>[r.x.buffer,r.v.buffer,r.force.buffer]
     const bytes=buffers(reply.rope).reduce((s,b)=>s+b.byteLength,0)
     const {x,v,force,...rest}=reply.rope
     const out={peak,includingCancelled:ipc.includingCancelled,order:ipc.order,liveSendMs:durations,transferBytes:bytes,
       jsonBytes:{init:size(init),command:size(input),meta:size({...reply,rope:rest})},probes:{}}
     // MessageChannel calls use structured serialization. Exclude setup,
     // delivery and per-message timer reads from these batches.
     for(const [key,value] of Object.entries({command:input,copy:reply,transfer:reply})){
       const batch=64
       const series=[]
       for(let i=0;i<12;i++){
         const channel=new MessageChannel()
         let n=0
         const done=new Promise(ok=>channel.port2.onmessage=()=>{if(++n===batch)ok()})
         const items=Array.from({length:batch},()=>{
           const item=structuredClone(value)
           return [item,key==='transfer'?buffers(item.rope):[]]
         })
         const t=performance.now()
         for(const [item,list] of items)channel.port1.postMessage(item,list)
         const elapsed=performance.now()-t
         await done
         channel.port1.close();channel.port2.close()
         if(i>0)series.push(elapsed*1000/batch)
       }
       out.probes[key]=series
     }
     return out
   })
   metrics.liveSend=stats(metrics.liveSendMs)
   metrics.sendUs=Object.fromEntries(Object.entries(metrics.probes).map(([k,v])=>[k,stats(v)]))
   report.rows.push({file,gc,...metrics})
   save('ipc',report)
   assert.equal(metrics.peak,1)
   console.log(file,metrics.peak,metrics.transferBytes,metrics.liveSend.mean)
   await p.close()
 }
 assert.deepEqual(report.errors,[])
}finally{await browser.close()}
