import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { compile } from '../dual/plans.mjs'
import { K01,K02 } from '../knots/plans.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const choice=process.argv[2]||'quick'
const soak=['A','B'].includes(choice)
const long=soak||choice==='pairs'
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-precise-memory-info']})
const viewport={width:1366,height:768}
const hash=b=>createHash('sha256').update(b).digest('hex')
const out=process.env.ROPE_OUT||'results/R01-FIX/'
mkdirSync(out,{recursive:true})
const data={viewport,long,soak,edge:browser.version(),quality:'Medium',errors:[],runs:[]}
const save=()=>writeFileSync(out+choice+'.json',JSON.stringify(data,null,2))
const stats=values=>{
  if(!values.length)return null
  const a=values.slice().sort((a,b)=>a-b),q=f=>a[Math.ceil(f*a.length)-1]
  return {n:a.length,median:q(.5),p95:q(.95),p99:q(.99),max:a.at(-1)}
}
const normal=compile([[140,'L',15],[100,'R',96],...Array.from({length:long?3800:80},(_,i)=>
 [180,'R',Math.round(140+90*Math.sin(i*.13)),Math.round(80+42*Math.cos(i*.26)),Math.round(310+40*Math.sin(i*.13))])])
const knot=plan=>compile([...plan.slice(0,-1),[1,'L'],[6100,'R']])
const signatures={}
try {
  for(const [pair,order] of (soak?[choice]:long?['AB','BA','AB','BA','AB']:['AB']).entries())for(const v of order){
    const file=v==='A'?'artifacts/R01/Rope-R01.html':'artifacts/R01-FIX/Rope-R01-FIX.html'
    const run={v,file,hash:hash(readFileSync(file)),pair,rows:[]}
    data.runs.push(run)
    const p=await browser.newPage({viewport,offline:true})
    const dev=await p.context().newCDPSession(p)
    await dev.send('Performance.enable')
    const memory=async()=>Object.fromEntries((await dev.send('Performance.getMetrics')).metrics.filter(e=>/JSHeap|Nodes|Listeners|LayoutCount|TaskDuration|RecalcStyleCount/.test(e.name)).map(e=>[e.name,e.value]))
    p.on('pageerror',e=>data.errors.push(e.message))
    const frames=ms=>p.evaluate(async ms=>{
      const frame=()=>new Promise(r=>requestAnimationFrame(r))
      const t=await frame(),a=[]
      let prev=t
      while(prev-t<ms){
        const now=await frame()
        a.push(now-prev)
        prev=now
      }
      return a
    },ms)
    run.empty=stats(await frames(1600))
    await p.goto(pathToFileURL(file).href+'?inspect&test')
    await p.evaluate(()=>localStorage.setItem('rope.workshop.04a',JSON.stringify({quality:'Medium',done:true,enabled:true})))
    await p.reload()
    await p.click('#train');await p.click('#K01')
    await p.waitForFunction(()=>window.ropeTiming().ticks>1500 && ropeAudio().loaded)
    run.device=await p.evaluate(()=>{
      const gl=document.querySelector('#view canvas').getContext('webgl2')
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return {dpr:devicePixelRatio,buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],renderer:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),gpuTimer:!!gl.getExtension('EXT_disjoint_timer_query_webgl2')}
    })
    run.warmup=long?30000:4500
    const single=compile([[120,'R',62],...Array.from({length:36},(_,i)=>[180,'R',200+Math.round(170*Math.sin(i*.26)),90,Math.round(110*Math.cos(i*.26))])])
    const probe={...normal,end:6200,commands:normal.commands.filter(a=>a.tick<6200)}
    const straight={commands:[],end:6200}
    const scenarios={cold:probe,normal,K01:knot(K01),K02:knot(K02),post:probe,straight,single}
    const zero=Date.now()
    if(soak)scenarios.ten=probe
    for(const [scenario,plan] of Object.entries(scenarios)){
      if(['K02','post','straight','ten'].includes(scenario)){
        await p.click('#back')
        if(scenario==='straight')await p.click('#enter')
        else{await p.click('#train');await p.click('#'+(scenario==='K02'?'K02':'K01'))}
        await p.waitForFunction(()=>ropeTiming().ticks>480)
      }
      if(scenario==='normal'||scenario==='ten'){
        await p.evaluate(plan=>ropeQueue(plan.commands,plan.end),normal)
        await p.waitForTimeout(scenario==='ten'?Math.max(1,600000-(Date.now()-zero)):run.warmup)
      }
      const before=await memory(),elapsed=(Date.now()-zero)/1000
      const capture=await p.evaluate(async({plan,timed})=>{
        const frame=()=>new Promise(r=>requestAnimationFrame(r))
        ropeQueue(plan.commands,plan.end)
        const start=performance.now(), samples=[],health=[];let next=0
        let q=ropeTiming(),last=-1
        while(q.ticks<plan.end){
          await frame()
          const t=performance.now()-start
          q=ropeTiming()
          if(t>475000 || document.querySelector('#status').textContent!=='Расчёт')throw Error('Solver stopped '+q.ticks)
          if(last<0&&q.ticks>=480)last=t
          samples.push([t,q.ticks,q.drawMs,performance.memory?.usedJSHeapSize])
          if(t>=next){
            const a=ropeAudio()
            health.push([t,q.events,q.ticks,q.batches,q.pending,a.sources,a.active,a.dropped,a.responses])
            next+=5000
          }
          if(timed&&last>=0&&t-last>=300000)break
        }
        const {observeMs,guideMs,frames,checks,checkMs}=q.mission??{}
        return {bytes:ropeBytes(),health,samples,packets:ropePackets(),ack:ropeAck(),audio:ropeAudio().enabled,observer:{observeMs,guideMs,frames,checks,checkMs}}
      },{plan,timed:long&&scenario==='normal'})
      const {bytes,samples,packets,ack,health,...rest}=capture
      const after=await memory()
      assert.ok(rest.audio&&packets.length)
      const state=hash(new Uint8Array(bytes))
      if(!(scenario==='normal'&&long)){
        signatures[scenario]??=state
        assert.equal(state,signatures[scenario],scenario+' x/v')
      }
      const raw='raw-'+choice+'-'+pair+v+'-'+scenario+'.json'
      writeFileSync(out+raw,JSON.stringify({samples,packets,ack,health}))
      let tick=0
      const stamped=packets.map(a=>[tick+=a[8],a])
      const windows=!scenario.startsWith('K')?{[scenario]:[480,plan.end]}:{loop:[480,plan.commands.at(-6).tick],pull:[plan.commands.at(-6).tick,plan.end-6100],released:[plan.end-6100,plan.end]}
      for(const [phase,[from,to]] of Object.entries(windows)){
        const s=samples.filter(a=>a[1]>=from && a[1]<=to)
        const [start,first,d0]=s[0],[end,last,d1]=s.at(-1)
        const duration=end-start,dt=s.slice(1).map((a,i)=>a[0]-s[i][0])
        const section=stamped.filter(([t])=>t>first&&t<=last).map(([,a])=>a)
        const sum=i=>section.reduce((v,a)=>v+a[i],0)
        const oneSec=[]
        for(let i=0,j=0;i<s.length;i++){
          while(j<s.length&&s[j][0]-s[i][0]<1000)j++
          if(j<s.length)oneSec.push((s[j][1]-s[i][1])/1.92/(s[j][0]-s[i][0]))
        }
        const row={scenario,phase,elapsed,before,after,raw,finalState:state,...rest,first,last,duration,
          rate:(last-first)/1.92/duration,slowestSecond:oneSec.length?Math.min(...oneSec):null,
          frame:stats(dt),medianFPS:1000/stats(dt).median,drawMs:(d1-d0)/dt.length,
          scheduled:stats(ack.filter(a=>a[1]>=first&&a[1]<last&&a[4]>=0).map(a=>a[4])),
          packets:section.length,busy:sum(2),solve:sum(0),copy:sum(3),send:sum(1),back:sum(4),commit:sum(5),
          accepted:sum(6),retries:sum(7),ticks:sum(8),pairs:sum(17),surfaces:sum(18),extra:sum(19)}
        assert.equal(row.ticks,last-first)
        run.rows.push(row)
        console.log(v,scenario,phase,row.rate.toFixed(3),row.medianFPS.toFixed(1),row.frame.p95.toFixed(1))
      }
      save()
      if(scenario==='K01'){
        const t=await p.evaluate(()=>ropeTiming())
        const dt=await frames(2400)
        const q=await p.evaluate(()=>ropeTiming())
        assert.equal(q.ticks,t.ticks)
        run.frozen={frame:stats(dt),drawMs:(q.drawMs-t.drawMs)/dt.length,tick:t.ticks}
      }
    }
    await p.close()
  }
  assert.equal(data.errors.length,0)
} catch(e){data.errors.push(e.message);throw e} finally {save();await browser.close()}
// Original pointer-to-visible-motion path on each build, separate from the scheduled input timings.
for(const version of soak?[choice]:['A','B']){
  const code=readFileSync('tools/knots/pointer.mjs','utf8')
    .replace('dist/Rope-04D.html',version==='A'?'artifacts/R01/Rope-R01.html':'artifacts/R01-FIX/Rope-R01-FIX.html')
    .replace("for (const version of ['A', 'B', 'C']) await run(version, 3800)","await run('C',6000)")
    .replace('results/04D/pointer.json',out+choice+'-pointer-'+version+'.json')
  execFileSync(process.execPath,['--input-type=module','-'],{input:code,stdio:['pipe','inherit','inherit']})
}
