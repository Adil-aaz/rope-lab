// Replays exactly the archived commands. The aggregate and nested timers overlap.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { replay } from '../../src/physics/session.ts'
const tag = process.argv[2] || 'candidate'
if (!/^[a-z0-9-]+$/.test(tag)) throw Error('Invalid label')
mkdirSync('results/R01',{recursive:true})
const rows = []
for (const id of ['K01','K02']) {
  const log = JSON.parse(readFileSync('results/04D/'+id+'.json'))
  const stops = [0,log.events[3].tick,log.events.at(-4).tick,log.events.at(-1).tick,log.end]
  for(const mode of ['plain','timers']) {
    const sim = replay({...log,events:[],end:0})
    const {r,c}=sim
    let i=0, manual=null, times={}
    if (mode==='timers') {
      c.profile=true
      for(const name of ['sweep','afterProjection','bending','depth','find','beforeProjection']){
        const original=c[name].bind(c)
        c[name]=(...args)=>{
          const t=performance.now()
          const result=original(...args)
          times[name]=(times[name]||0)+performance.now()-t
          return result
        }
      }
    }
    for (const [j,end] of stops.slice(1).entries()) {
      const start = r.ticks, extra=c.refinements
      times={}
      for(const key in c.timing)c.timing[key]=0
      let pairs=0, candidates=0, substeps=0
      const t=performance.now()
      while (r.ticks<end) {
        while(log.events[i]?.tick===r.ticks){
          const input = log.events[i++].input
          sim.apply(input)
          manual=input.manual
        }
        sim.step(manual)
        pairs+=c.count
        candidates+=c.candidates.length
        substeps+=c.substeps
      }
      const ms=performance.now()-t
      const digest=createHash('sha256').update(r.x).update(r.v).digest('hex')
      const row={id,mode,phase:['start','loop','pull','released'][j],start,end,ms,us:ms*1000/(end-start),
        pairs,candidates,substeps,extra:c.refinements-extra,retries:c.retries,hash:digest,
        D:c.D,tableLoss:c.support.D,work:c.totalWork,lost:r.lost,depth:c.maxDepth,peakStrain:c.peakStrain,
        inclusive:times,nested:{...c.timing}}
      if(mode==='timers') assert.equal(rows.find(v=>v.id===id&&v.end===end).hash,digest)
      rows.push(row)
      console.log(id,mode,row.phase,Math.round(row.us),'us',row.extra,'extra',row.pairs,'pairs')
    }
  }
}
writeFileSync('results/R01/'+tag+'.json', JSON.stringify({node:process.version,rows},null,2))
if (tag!=='baseline') {
  const old=JSON.parse(readFileSync('results/R01/baseline.json')).rows
  const invariants=({ms,us,inclusive,nested,...record})=>record
  assert.deepEqual(rows.map(invariants),old.map(invariants))
}
