// Check the evidence against the archived control, independent of timing thresholds.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {json,read,save,out,ref} from './lab.mjs'
const old=name=>json('results/R01/'+name+'.json')
const fix=name=>json(out+name+'.json')
const hashes=json('tools/r01fix/artifacts.json')
for(const [path,hash] of Object.entries(hashes))assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),hash)
const hash=hashes['artifacts/R01-FIX/Rope-R01-FIX.html']
const unit=read(out+'unit.txt')
assert.match(unit,/pass 169\b/)
assert.match(unit,/fail 0\b/)
const evidence={ref,hashes,unit:{archived:166,added:3,passed:169},interactions:{}}
for(const name of ['smoke','gestures','layers','hybrid','rings','K02']){
  const r=fix(name)
  assert.equal(r.hash,hash)
  assert.deepEqual(r.errors,[])
  assert.deepEqual(r.checks,old(name).checks)
  evidence.interactions[name]=r.checks.length
}
const launch=fix('launch')
assert.equal(launch.sha256,hash)
assert.equal(launch.status,200)
assert.deepEqual(launch.errors,[])
assert.deepEqual(launch.fileRequests,[])
evidence.launch=launch
const regression=fix('regression')
assert.deepEqual(regression,old('regression'))
assert.equal(regression.length,9)
assert.ok(regression.every(r=>r.status==='PASS'))
const det=json('results/determinism-r01-fix.json')
assert.equal(det.sha256,hash)
assert.deepEqual(det.errors,[])
assert.equal(det.rows.length,15)
assert.ok(det.rows.every(r=>r.pass&&r.x===0&&r.v===0))
evidence.browser={suites:8,archivedReplays:det.rows.length,maxDx:0,maxDv:0}
const energy=fix('energy-B')
assert.deepEqual(energy,fix('energy-A'))
assert.deepEqual(energy,json('results/energy-04b.json'))
assert.equal(energy.length,24)
assert.ok(energy.every(x=>x.pass))
const sample=name=>energy.find(x=>x.id===name&&x.version==='D'&&x.frequency===1920)
evidence.energy={equal:energy.length,E02:sample('E09').relative,E04:sample('E05').relative,axialLoss:sample('E01').loss}
const corpus=fix('validation'),control=old('validation')
assert.deepEqual(corpus.summary,control.summary)
assert.ok(corpus.summary.every(s=>!s.FP&&!s.FN))
const verdicts=rows=>rows.map(({tag,outcomes})=>[tag,outcomes.map(x=>[x.id,x.status,x.kind,x.score])]).sort((a,b)=>a[0].localeCompare(b[0]))
assert.deepEqual(verdicts(corpus.trials),verdicts(control.trials))
evidence.classifier={files:corpus.trials.length,summary:corpus.summary}
const bunch=rows=>rows.map(r=>[r.seed,r.retries,r.outcome.map(x=>x.status)])
evidence.bunches=bunch(fix('random-bunch'))
assert.deepEqual(evidence.bunches,bunch(old('random-bunch')))
assert.equal(evidence.bunches.length,4)
assert.ok(evidence.bunches.every(r=>!r[2].includes('CORRECT')))
const trace=fix('parity'),worker=fix('worker')
assert.equal(trace.length,12)
assert.deepEqual(worker.errors,[])
const mouse=old('verify').replays
for(const {name,hash} of mouse){
  const replay=trace.find(r=>r.name==='mouse-'+name)
  assert.equal(replay.hash,hash)
  assert.equal(replay.verdict,'CORRECT')
  assert.equal(worker.runs.find(r=>r.name===name).hash,hash)
}
evidence.parity={traces:trace.length,ticks:trace.reduce((n,r)=>n+r.ticks,0),mouseLogs:mouse.length}
const A=fix('A').runs[0],B=fix('B').runs[0]
assert.equal(A.hash,hashes['artifacts/R01/Rope-R01.html'])
assert.equal(B.hash,hash)
assert.equal(A.rows.length,12)
assert.equal(A.rows.length,B.rows.length)
for(const [i,a] of A.rows.entries()){
  const b=B.rows[i]
  assert.equal(a.scenario,b.scenario)
  assert.equal(a.phase,b.phase)
  if(a.scenario!=='normal')assert.equal(a.finalState,b.finalState)
}
evidence.diagnosticExceptions=fix('summary').issues
const ipc=fix('ipc')
assert.deepEqual(ipc.errors,[])
assert.equal(ipc.rows.length,2)
evidence.ipc=ipc.rows.map(r=>{
  assert.equal(r.transferBytes,6984)
  assert.equal(r.peak,1)
  return {file:r.file,maxOutstanding:r.peak,includingCancelled:r.includingCancelled}
})
save('verification',evidence)
console.log('Regression comparison passed',evidence.parity,evidence.energy)
