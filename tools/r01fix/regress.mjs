// Adapt the existing tests in dist. Never retarget any of their archived inputs.
import {mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {out,read,json,save} from './lab.mjs'
import assert from 'node:assert/strict'
const temp='dist/fix-tests/'
mkdirSync(temp,{recursive:true})
const run=(name,code,args=[])=>{
  const path=temp+name+'.mjs'
  writeFileSync(path,code)
  const {status}=spawnSync(process.execPath,[path,...args],{stdio:'inherit'})
  return status===0
}
const suite=process.argv[2]
const route=source=>source.replaceAll('results/R01','results/R01-FIX')
  .replaceAll('dist/Rope-R01.html','dist/Rope-R01-FIX.html')
  .replaceAll('-r01.json','-r01-fix.json')
if(suite==='energy'){
  const energy=read('tools/feel/energy.mjs')
    .replace("from './plans.mjs'","from '../../tools/feel/plans.mjs'")
    .replace("from '../energy03d.mjs'","from './energy03d.mjs'")
  writeFileSync(temp+'energy03d.mjs',read('tools/energy03d.mjs'))
  for(const v of ['A','B']){
    let helper=read('tools/revision03d.mjs')
    if(v==='A')helper=helper.replace("tag === 'base'\n        ? execFileSync","true\n        ? execFileSync").replace("base + ':' + path","'c56c95c:' + path")
    if(v==='A')assert.match(helper,/c56c95c:/)
    writeFileSync(temp+'revision03d.mjs',helper)
    assert.ok(run('energy',energy.replace('results/energy-04b.json',out+'energy-'+v+'.json')))
  }
  assert.deepEqual(json(out+'energy-A.json'),json(out+'energy-B.json'))
}else if(suite==='corpus'||suite==='archive'){
  const harness=route(read('tools/r01/check.mjs'))
  assert.ok(run('check',harness,suite==='archive'?['--browser']:[]))
  if(suite==='archive'){
    const rows=json('results/determinism-r01-fix.json').rows
    assert.equal(rows.length,15)
    assert.ok(rows.every(r=>r.pass&&!r.x&&!r.v))
  }else{
    const old=json('results/R01/validation.json')
    assert.deepEqual(json(out+'validation.json').summary,old.summary)
    assert.equal(json(out+'random-bunch.json').length,4)
  }
}else if(suite==='ui'){
  const ui=route(read('tools/r01/ui.mjs')).replace('../knots/','../../tools/knots/').replace('artifacts/R01/','dist/fix-tests/')
  const success={}
  for(const name of ['smoke','gestures','layers','hybrid','rings','K02']){
    const ok=run('ui',ui,[name])
    if(existsSync(out+name+'.json'))success[name]=json(out+name+'.json').checks
    if(!ok)success[name]=false
    save('interactions',success)
  }
  const launch=route(read('tools/r01/launch.mjs')).replaceAll('Rope-R01.html','Rope-R01-FIX.html')
    .replaceAll('artifacts/R01/','artifacts/R01-FIX/')
  success.launch=run('launch',launch)
  save('interactions',success)
  assert.ok(Object.values(success).every(Boolean))
}else throw Error('Choose corpus, archive, energy or ui')
