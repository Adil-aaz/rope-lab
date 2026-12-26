// Coarse profiling and a deliberately separate high-overhead microscope.
// The generated copies are never part of the production bundle.
import { variant,logs,hash,save,extra,stats,fresh } from './lab.mjs'
import { performance, PerformanceObserver } from 'node:perf_hooks'
import assert from 'node:assert/strict'
const ref=process.argv[2]!=='B'
const data={version:ref?'A':'B',node:process.version,rows:[],gc:[]}
let mode, name, bucket, depth=0
const starts=new Float64Array(64),children=new Float64Array(64)
globalThis.enter=()=>{children[depth]=0;starts[depth++]=performance.now()}
globalThis.leave=key=>{
  const ms=performance.now()-starts[--depth]
  if(depth)children[depth-1]+=ms
  const q=bucket[key]??={n:0,total:0,own:0,samples:[]}
  q.n++
  q.total+=ms
  q.own+=ms-children[depth]
  // Deterministic thinning for very frequent calls, keep bounded memory.
  if(q.n<=8192)q.samples.push(ms)
  else {
    const j=Math.imul(q.n,0x9e3779b1)>>>0
    const k=Math.floor((j/4294967296)*q.n)
    if(k<8192)q.samples[k]=ms
  }
}
function instrument(file,s,detail){
  function span(first,last,key){
    assert.ok(s.includes(first)&&s.includes(last),first)
    s=s.replace(first,'globalThis.enter(); '+first)
    s=s.replace(last,'globalThis.leave('+key+'); '+last)
  }
  if(file==='session.ts')s=s.replace('const s = c.support\n    return {','globalThis.enter(); try { const s = c.support\n    return {')
    .replace('    }\n  }\n}\nexport type Job', "    } } finally {globalThis.leave('snapshotSetup')}\n  }\n}\nexport type Job")
  if(file==='model.ts')span('let lower = 0','let dl = 0\n  for (let i = n - 1; i >= root;',"'tridiagonalForward'")
  if(file==='pairs.ts')span('this.visit(1, 1)','return keys',"'treeTraversal'")
  if(file==='self.ts'){
    span('this.rollback?.()', 'if (!substep) throw',"'restoreRollback'")
    if(detail)span('const dot = a * nx + b * ny + e * nz','this.slip ||= !stick',"stick?'stickLaw':'slideLaw'")
  }
  if(file==='contact.ts' && detail)span('const X = x[j] - old[j] - W * T[j]', 'if (final) {\n        const work', "stick?'tableStick':'tableSlide'")
  const marks={
    'session.ts':{run:'batch',apply:'commands',step:'nominal'},
    'sound.ts':{observe:'acousticObservation'},
    'model.ts':{blockLengths:'stretchBlock',step:'integrate'},
    'vectorBend.ts':{solve:'bendBlock'},
    'metrics.ts':{metrics:'energyCheck'},
    'manipulation.ts':{beforeProjection:'gripPass',project:'gripProject',slew:'gripSlew',finish:'diagnostics',beginAttempt:'backup',depth:'penetration',advance:'gripAndStep'},
    'contact.ts':{project:"this.surface.kind==='floor'?'table':'post'",friction:"plane?'tableFriction':'postFriction'"},
    'pairs.ts':{find:'broad',...(detail?{measure:'capsuleDistance'}:{})},
    'self.ts':{project:'selfAndSupports',sweep:"p?'repeatSweep':'firstSweep'",finish:'selfFinish',depth:'selfDepth',
      ...(detail?{normal:'normal',tangent:'selfFriction',separated:'separatingAxis',undo:'undoImpulse'}:{})}
  }[file]
  if(!marks)return s
  for(const [method,label] of Object.entries(marks)){
    const pattern=new RegExp('^(  |(?:export )?function )'+method+'\\([^\\n]*\\) \\{','m')
    const match=pattern.exec(s)
    assert.ok(match,file+' '+method)
    const start=match.index+match[0].length
    const stop=s.indexOf(match[1]==='  '?'\n  }':'\n}',start)
    const expr=label.includes('?')?label:JSON.stringify(label)
    s=s.slice(0,start)+'globalThis.enter(); try {'+s.slice(start,stop)+'\n} finally {globalThis.leave('+expr+')}'+s.slice(stop)
  }
  return s
}
const obs=new PerformanceObserver(list=>{
  for(const e of list.getEntries())data.gc.push([e.startTime,e.duration,e.detail.kind])
})
obs.observe({entryTypes:['gc']})
const plain=await variant('clean',ref)
const scenarios={S01:extra(plain,'dual'),post:extra(plain,'bollard'),...logs}
const outputs={}
for(mode of ['plain','coarse','detail']){
  const lib=mode==='plain'?plain:await variant(mode,ref,(f,s)=>instrument(f,s,mode==='detail'))
  for([name] of Object.entries(scenarios)){
    const log=scenarios[name], sim=fresh(lib,log), {r,c}=sim
    const windows=name.startsWith('K')?[log.events.at(-4).tick,log.events.at(-1).tick,log.end]:[log.end]
    let i=-1
    for(const end of windows){
      bucket={}
      const start=r.ticks, ts=performance.now(), retry=c.retries
      let pairs=0, candidates=0, steps=0, extra=0,peak=0, packets=0
      const batch=[], copy=[]
      while(r.ticks<end){
        if(log.events[i+1]?.tick===r.ticks)i++
        const count=Math.min(16,(log.events[i+1]?.tick??end)-r.ticks,end-r.ticks)
        const t=performance.now()
        const reply=sim.run(log.events[i].input,count,Infinity,false,true)
        if(reply.error)throw Error(reply.error)
        const a=performance.now()
        batch.push(a-t)
        // Same arrays as the real worker snapshot.
        const x=r.x.slice(),v=r.v.slice(),force=r.force.slice()
        copy.push(performance.now()-a)
        assert.equal(x.length+v.length+force.length,3*r.x.length)
        pairs+=reply.pairs;steps+=reply.acceptedSubsteps;extra+=reply.extra
        candidates+=c.candidateCount;peak=Math.max(peak,c.candidateCount);packets++
      }
      const ms=performance.now()-ts
      assert.equal(depth,0)
      const key=name+'-'+end
      outputs[key]??=hash(r)
      assert.equal(hash(r),outputs[key])
      const row={name,mode,start,end,ts,ms,us:1000*ms/(end-start),hash:outputs[key],steps,extra,retries:c.retries-retry,pairs,avgCandidates:candidates/packets,peak,batch:stats(batch),copy:stats(copy),cost:{}}
      for(const [k,q] of Object.entries(bucket)){
        const {n,total,own,samples}=q
        row.cost[k]={n,total,own,meanUs:total*1000/n,p95Us:stats(samples).p95*1000,ownPercent:100*own/ms}
      }
      const baseline=data.rows.find(a=>a.name===name&&a.end===end)
      row.overhead=baseline?ms/baseline.ms-1:0
      data.rows.push(row)
      console.log(mode,key,Math.round(row.us),pairs)
      await new Promise(ok=>setImmediate(ok))
      save('profile-'+data.version,data)
    }
  }
}
obs.disconnect()
