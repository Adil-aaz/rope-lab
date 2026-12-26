// No timers, material switches or test globals in the shipped code.
import {build} from 'vite'
import {chromium} from 'playwright-core'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {stats,read,save} from './lab.mjs'
import {compile} from '../dual/plans.mjs'
import {K01} from '../knots/plans.mjs'
import assert from 'node:assert/strict'
const prefix='dist/shader/'
const watch=(key,code)=>'{const now=performance.now();'+code+'; (window.timings.'+key+'??=[]).push(performance.now()-now)}'
function monitor(renderer,scene,surface,rope,shade,sunlight){
  const gl=renderer.getContext()
  const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const pending=[]
  let board,mode=false,frame=0,focus=null
  const key=mesh=>mesh===rope?'rope':mesh===shade?'shadow':mesh===sunlight?'sunlight':mesh===board?'table':mesh.material.transparent?'alpha':'room'
  const begin=()=>{
    const q=gl.createQuery()
    gl.beginQuery(ext.TIME_ELAPSED_EXT,q)
    return q
  }
  function end(k,q){
    gl.endQuery(ext.TIME_ELAPSED_EXT)
    pending.push([k,q])
  }
  const counts={}
  scene.traverse(m=>{
    if(!m.isMesh)return
    if(m.material===surface)board=m
    const name=key(m)
    const c=counts[name]??={vertices:0,triangles:0}
    c.vertices+=m.geometry.attributes.position.count
    c.triangles+=(m.geometry.index?.count??m.geometry.attributes.position.count)/3
    let q
    m.onBeforeRender=()=>{if(focus==='part')q=begin()}
    m.onAfterRender=()=>{if(q){end(name,q);q=null}}
  })
  const original=renderer.render.bind(renderer)
  renderer.render=(s,c)=>{
    const sample=window.timings
    if(ext&&gl.getParameter(ext.GPU_DISJOINT_EXT)){
      for(const [,q] of pending.splice(0))gl.deleteQuery(q)
    }
    while(pending.length&&gl.getQueryParameter(pending[0][1],gl.QUERY_RESULT_AVAILABLE)){
      const [name,q]=pending.shift()
      ;(sample[name+'GPU']??=[]).push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6)
      gl.deleteQuery(q)
    }
    focus=!ext?null:mode?'part':frame++%3===0?'total':null
    const q=focus==='total'?begin():null
    const t=performance.now()
    original(s,c)
    ;(sample.render??=[]).push(performance.now()-t)
    if(q)end('scene',q)
    window.drawCounts={...renderer.info.render,counts,lights:scene.children.filter(m=>m.isLight).length}
  }
  const observer=new MutationObserver(changes=>{window.writes+=changes.length})
  observer.observe(document.getElementById('hud'),{childList:true,attributes:true,characterData:true,subtree:true})
  window.setMode=(early,parts)=>{
    board.renderOrder=early?-1:0
    mode=parts
  }
}
await build({logLevel:'error',build:{outDir:prefix},plugins:[{name:'bench-instrument',enforce:'pre',transform(s,id){
  s=s.replaceAll('\r','')
  if(id.endsWith('/game/workshop.ts'))return s.replace('  let quality = 1', '  ;('+monitor.toString()+')(renderer,scene,surface,ropeMesh,strip.mesh,lightmap)\n  let quality = 1')
    .replace('meshes[quality].update(r.x, r.mat.diameter * 0.5)',watch('geometryNormals','meshes[quality].update(r.x, r.mat.diameter * 0.5)'))
    .replace('strip.update(r, shadows)',watch('shadowUpdate','strip.update(r, shadows)'))
  if(id.endsWith('/main.ts')){
    for(const [k,expr] of Object.entries({grips:'hand.draw()',sound:'sound.update(view.rig.camera)',hud:'game.hud(r, contact)',lesson:'school.frame(r, t)',observer:'school.observe(r, runner.log)'}))s=s.replace(expr,watch(k,expr))
    return 'window.timings={};window.writes=0;\n'+s
  }
}}]})
execFileSync(process.execPath,['--input-type=module','-'],{input:read('tools/offline.ts').replace('name: string','name').replaceAll("'dist/", "'"+prefix).replaceAll("'dist' +", "'dist/shader' +")})
const browser=await chromium.launch({channel:'msedge',headless:true})
const report={edge:browser.version(),errors:[],runs:[]}
try{
 const page=await browser.newPage({offline:true,viewport:{width:1366,height:768}})
 page.on('pageerror',e=>{report.errors.push(e.message);console.error(e.message)})
 for(const [dpr,ghost] of [[1,false],[1,true],[2,false]]){
   const dev=await page.context().newCDPSession(page)
   await dev.send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:dpr,mobile:false})
   await page.goto(pathToFileURL(prefix+'Rope-R01-FIX.html').href+'?test&inspect'+(ghost?'&profileGhost':''))
   await page.click('#train');await page.click('#K01')
   await page.waitForFunction(()=>window.ropeTiming().ticks>500)
   const trials=ghost||dpr===2?['A']:['A','B','B','A','parts','half']
   for(const mode of trials){
     if(mode==='half')await dev.send('Emulation.setDeviceMetricsOverride',{width:683,height:384,deviceScaleFactor:1,mobile:false})
     const q=await page.evaluate(async ({mode,plan})=>{
       setMode(mode==='B',mode==='parts')
       const frame=()=>new Promise(r=>requestAnimationFrame(r))
       ropeQueue(plan.commands,plan.end)
       while(ropeTiming().ticks<450)await frame()
       window.timings={};window.writes=0
       const dt=[],start=performance.now()
       let t=start
       while(ropeTiming().ticks<plan.end){
         await frame()
         dt.push(performance.now()-t)
         t=performance.now()
         if(t-start>30000)throw Error('timeout')
       }
       const gl=document.querySelector('#view canvas').getContext('webgl2')
       return {dt,drawCounts,writes,timings,buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight]}
     },{mode,plan:compile(K01.slice(0,9))})
     const {timings,dt,...other}=q
     const metrics=Object.fromEntries(Object.entries({...timings,dt}).map(([k,a])=>[k,stats(a)]))
     const row={mode,dpr,ghost,...other,metrics,raw:{timings,dt}}
     console.log(mode,dpr,ghost,metrics.sceneGPU?.median,metrics.dt.p95,metrics.geometryNormals?.mean)
     report.runs.push(row)
     save('graphics',report)
   }
   await dev.detach()
 }
 assert.equal(report.errors.length,0)
}finally{await browser.close()}
