// Runs the shipped inline Worker in an idle page. Includes startup, cloning
// commands, solver work and returning x/v. No change to the 10 ms live budget.
import { chromium } from 'playwright-core'
import {pathToFileURL} from 'node:url'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const json=f=>JSON.parse(readFileSync(f,'utf8'))
const out=process.env.ROPE_OUT||'results/R01-FIX/'
mkdirSync(out,{recursive:true})
const data={runs:[],errors:[]}
const save=()=>writeFileSync(out+'worker.json',JSON.stringify(data,null,2))
const b=await chromium.launch({channel:'msedge',headless:true})
const bunch=json('results/R01/random-bunch.json')[0].log
const hash=({x,v})=>createHash('sha256').update(Float64Array.from(x)).update(Float64Array.from(v)).digest('hex')
let ref
try{
 for(const [j,seq] of ['AB','BA','AB','BA'].entries())for(const v of seq){
   const p=await b.newPage({offline:true,viewport:{width:1366,height:768}})
   p.on('pageerror',e=>data.errors.push(e.message))
   const file=v==='A'?'artifacts/R01/Rope-R01.html':'artifacts/R01-FIX/Rope-R01-FIX.html'
   await p.goto(pathToFileURL(file).href+'?test&inspect')
   const run=async(name,log,expected)=>{
     const r=await p.evaluate(async log=>{
       const t=performance.now()
       const result=await ropeReplay(log)
       return {...result,ms:performance.now()-t}
     },log)
     const digest=hash(r)
     assert.equal(r.ticks,log.end)
     assert.ok(r.x.every(Number.isFinite)&&r.v.every(Number.isFinite))
     if(expected)assert.equal(digest,expected)
     data.runs.push({name,v,j,hash:digest,ms:r.ms,rate:r.ticks/1.92/r.ms,ticks:r.ticks,bytes:JSON.stringify(log).length})
     save()
     return digest
   }
   ref=await run('S09',bunch,ref)
   if(j===3&&v==='B'&&!process.argv.includes('--short')){
     for(const row of json('results/R01/verify.json').replays)
       await run(row.name,json('results/R01/mouse-'+row.name+'.json'),row.hash)
   }
   await p.close()
 }
 assert.deepEqual(data.errors,[])
 console.log('Worker replays',data.runs.length)
}finally{save();await b.close()}
