// Local test page only. Measure the live scene on a fixed accepted tick.
// Query a complete WebGL submission once every 4 frames and poll asynchronously.
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { compile } from '../dual/plans.mjs'
import { K01 } from '../knots/plans.mjs'
import assert from 'node:assert/strict'

const b=await chromium.launch({channel:'msedge',headless:true})
const result={edge:b.version(),errors:[],runs:[]}
try{
  const p=await b.newPage({offline:true,viewport:{width:1366,height:768}})
  p.on('pageerror',e=>result.errors.push(e.message))
  await p.goto(pathToFileURL('dist/Rope-R01.html').href+'?inspect&test')
  await p.evaluate(()=>localStorage.setItem('rope.workshop.04a',JSON.stringify({quality:'Medium',enabled:true,done:true})))
  await p.reload()
  await p.click('#train');await p.click('#K01')
  await p.waitForFunction(()=>ropeTiming().ticks>500)
  const plan=compile(K01.slice(0,9))
  await p.evaluate(({commands,end})=>ropeQueue(commands,end),plan)
  await p.waitForFunction(end=>ropeTiming().ticks===end,plan.end)
  for(const [width,height] of [[1366,768],[683,384]]){
    await p.setViewportSize({width,height})
    await p.waitForTimeout(900)
    for(const instrument of [false,true]){
      const run=await p.evaluate(async instrument=>{
        const gl=document.querySelector('#view canvas').getContext('webgl2')
        const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
        const request=window.requestAnimationFrame.bind(window)
        const rows=[],gpu=[],queries=[]
        let uploads=0,uploadMs=0,calls=0,disjoint=0
        const original={}
        if(instrument){
          for(const k of ['bufferData','bufferSubData','drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
            original[k]=gl[k]
            gl[k]=function(...args){
              if(k.startsWith('draw')){
                calls++
                return original[k].apply(this,args)
              }
              const t=performance.now()
              const value=original[k].apply(this,args)
              uploads++
              uploadMs+=performance.now()-t
              return value
            }
          }
        }
        const frame=()=>new Promise(r=>request(r))
        const t0=await frame(),s=ropeTiming(),baseline=ropeBytes()
        let prev=t0,last=s.drawMs,q=null
        for(let i=0;i<210;i++){
          if(instrument&&ext&&!(i%4)){
            q=gl.createQuery()
            gl.beginQuery(ext.TIME_ELAPSED_EXT,q)
          }
          const t=await frame()
          if(q){gl.endQuery(ext.TIME_ELAPSED_EXT);queries.push(q);q=null}
          const now=ropeTiming()
          rows.push([t-prev,now.drawMs-last,uploads,uploadMs,calls])
          if(instrument&&ext){
            if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
              disjoint++
              for(const query of queries.splice(0))gl.deleteQuery(query)
            }
            while(queries.length && gl.getQueryParameter(queries[0],gl.QUERY_RESULT_AVAILABLE)){
              const query=queries.shift()
              gpu.push(gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6)
              gl.deleteQuery(query)
            }
          }
          prev=t;last=now.drawMs;uploads=uploadMs=calls=0
        }
        for(const name in original)gl[name]=original[name]
        for(const query of queries)gl.deleteQuery(query)
        return {instrument,buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
          tick:s.ticks,stable:ropeTiming().ticks===s.ticks&&ropeBytes().every((v,i)=>baseline[i]===v),
          frameMs:(prev-t0)/rows.length,drawMs:(last-s.drawMs)/rows.length,disjoint,
          timer:!!ext,glError:gl.getError(),gpu,rows}
      },instrument)
      assert.ok(run.stable&&!run.glError)
      console.log(run.buffer,run.instrument,run.frameMs,run.drawMs,run.gpu.length)
      result.runs.push(run)
      writeFileSync('results/R01/render.json',JSON.stringify(result))
    }
  }
  assert.equal(result.errors.length,0)
}finally{await b.close()}
