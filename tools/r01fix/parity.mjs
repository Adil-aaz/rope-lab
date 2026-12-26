import {variant,logs,extra,hash,save,json,stats,fresh,out} from './lab.mjs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {classify} from '../../src/lessons/validator.ts'
const a=await variant('base',true),b=await variant('new',false)
const audit=process.argv.includes('--audit')
const rows=[]
function eq(x,y){
  assert.ok(Buffer.from(x.buffer,x.byteOffset,x.byteLength).equals(Buffer.from(y.buffer,y.byteOffset,y.byteLength)))
}
function contact(c){
  return [c.count,c.candidateCount,c.support.count,c.retries,c.refinements,c.substeps,c.D,c.slideLoss,c.support.D,c.totalWork,c.lastDepth,c.maxDepth,c.peakStrain,c.maxExcess,c.load,c.traction,c.stuck,c.sliding,c.grip,c.right,c.active.map(p=>[p.i,p.j,p.s,p.t,p.d,p.lambda,p.friction,p.slip])]
}
function apply(s,log,i){
  if(log.events[i+1]?.tick===s.r.ticks)s.apply(log.events[++i].input)
  return i
}
if(audit){
  const all={...logs,post:extra(a,'bollard'),straight:extra(a,'dual')}
  for(const {seed,log} of json('results/R01/random-bunch.json').slice(1))all['bundle'+seed]=log
  for(const {name} of json('results/R01/verify.json').replays)all['mouse-'+name]=json('results/R01/mouse-'+name+'.json')
  for(const [name,log] of Object.entries(all)){
    const A=fresh(a,log),B=fresh(b,log)
    let i=-1
    const digest=createHash('sha256')
    while(A.r.ticks<log.end){
      apply(B,log,i)
      i=apply(A,log,i)
      const manual=log.events[i].input.manual
      A.step(manual);B.step(manual)
      eq(A.r.x,B.r.x);eq(A.r.v,B.r.v)
      assert.ok(B.r.x.every(Number.isFinite)&&B.r.v.every(Number.isFinite))
      assert.equal(A.r.ticks,B.r.ticks)
      const payload=JSON.stringify(contact(A.c))
      assert.equal(JSON.stringify(contact(B.c)),payload)
      assert.equal(A.r.lost,B.r.lost)
      digest.update(B.r.x).update(B.r.v).update(payload)
    }
    assert.deepEqual(A.c.rejections,B.c.rejections)
    const row={name,ticks:log.end,hash:hash(B.r),trace:digest.digest('hex'),retries:B.c.retries}
    if(name.startsWith('mouse-')){
      const old=json('results/R01/verify.json').replays.find(q=>name==='mouse-'+q.name)
      assert.equal(old.hash,row.hash)
      row.verdict=classify(B.r.x,name==='mouse-K02'?'K02':'K01').status
      assert.equal(row.verdict,'CORRECT')
    }
    rows.push(row)
    console.log(name,row.ticks,row.retries)
    save('parity',rows)
  }
}else{
  const label=process.argv[2]||'final'
  if(!/^[a-z0-9-]+$/.test(label))throw Error('bad label')
  const trials={bunch:logs.S09,K02:logs.K02}
  if(label==='final')trials.K01=logs.K01
  for(const [id,log] of Object.entries(trials)){
    let first
    for(const [j,seq] of ['AB','BA','AB','BA'].entries())for(const v of seq){
      const lib=v==='A'?a:b
      const start=performance.now()
      const {r,c}=lib.replay(log)
      const ms=performance.now()-start
      const signature=hash(r)+JSON.stringify(contact(c))
      first??=signature
      assert.equal(first,signature,id+' '+v)
      const row={id,v,j,warmup:!j,ms,us:ms*1000/log.end,hash:hash(r),retries:c.retries}
      rows.push(row)
      save('paired-'+label,rows)
    }
    const med=v=>stats(rows.filter(r=>r.id===id&&r.v===v&&r.j).map(r=>r.us)).median
    console.log(id,med('A'),med('B'),med('A')/med('B'))
  }
}
