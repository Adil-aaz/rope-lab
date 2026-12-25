import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {replay as current} from '../../src/physics/session.ts'
const base='5582a6e7181f81492180915da9dc5d4a212eb355', copy='dist/reference'
for(const file of execFileSync('git',['ls-tree','-r','--name-only',base,'src/physics'],{encoding:'utf8'}).trim().split('\n')){
  const target=join(copy,file)
  mkdirSync(join(target,'..'),{recursive:true})
  writeFileSync(target,execFileSync('git',['show',base+':'+file]))
}
const {replay:original}=await import(pathToFileURL(copy+'/src/physics/session.ts').href)
const rows=[]
for (const id of ['K01','K02']) {
  const log=JSON.parse(readFileSync('results/04D/'+id+'.json'))
  const hash=({r,c})=>createHash('sha256').update(r.x).update(r.v).update(JSON.stringify([c.D,c.support.D,c.totalWork,c.count,c.refinements,c.retries,c.maxDepth,c.peakStrain,r.lost])).digest('hex')
  let expected
  for(const [pair,sequence] of ['AB','BA','AB','BA'].entries()){
    for(const variant of sequence) {
      const t=performance.now()
      const sim=(variant==='A'?original:current)(log)
      const ms=performance.now()-t
      const digest=hash(sim)
      expected??=digest
      assert.equal(digest,expected)
      rows.push({pair,id,variant,warmup:!pair,ms,digest})
      console.log(id,pair,variant,Math.round(ms))
      writeFileSync('results/R01/paired.json',JSON.stringify(rows,null,2))
    }
  }
}
