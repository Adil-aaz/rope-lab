import {chromium} from 'playwright-core'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {K01,K02} from '../knots/plans.mjs'
import assert from 'node:assert/strict'
const file='dist/Rope-R01.html', dir='artifacts/R01/'
mkdirSync(dir,{recursive:true});mkdirSync('results/R01',{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({offline:true,viewport:{width:1366,height:768}})
page.setDefaultTimeout(15000)
const result={hash:createHash('sha256').update(readFileSync(file)).digest('hex'),edge:browser.version(),errors:[],requests:[],checks:[]}
page.on('pageerror',e=>{console.error(e);result.errors.push(e.message)})
page.on('request',req=>{if(/^https?:/.test(req.url()))result.requests.push(req.url())})
const shot=name=>page.screenshot({path:dir+name+'.jpg',quality:89})
const click=id=>page.click('#'+id)
const wait=async count=>{
 const t=await page.evaluate(()=>ropeTiming().ticks)
 await page.waitForFunction(end=>ropeTiming().ticks>=end,t+count)
}
const read=()=>page.evaluate(()=>{
 const snap=ropeSnapshot(),{r,contact:c}=JSON.parse(snap.physics)
 const hands={L:c.grip,R:c.right}
 return {L:c.grip,R:c.right,t:r.ticks,points:snap.points,rect:snap.rect,pose:snap.pose,stats:ropeTiming(),x:Object.values(r.x),y:document.querySelector('#distance').textContent}
})
const m=page.mouse
const check=(b,what)=>{assert.ok(b,what);console.log(what);result.checks.push(what)}
const start=async(mode='hybrid',id='K01')=>{
 await page.goto(pathToFileURL(file).href+'?inspect&test')
 await click('prefs');await page.selectOption('#gripMode',mode);await click('done')
 if(id==='free')await click('enter')
 else{await click('train');await click(id)}
 await wait(320)
}
const test=process.argv[2]||'smoke'
try{
 if(['hybrid','rings','K02','demo'].includes(test)){
 const mode=test==='rings'?test:'hybrid',id=test==='K02'?test:'K01'
 await start(mode,id)
 const finish=test==='demo'?await (await import('./capture.mjs')).capture(page):null
 if(finish)await page.waitForTimeout(1100)
 result.moves=[]
 let i=0
 for(const [time,h,...a] of id==='K01'?K01:K02){
   const s=await read()
   if(h==='X') await click('dropBoth')
   else if(!a.length)await click(h==='L'?'dropLeft':'dropRight')
   else if(a.length===1)await m.click(...s.points[a[0]])
   else {
     const g=s[h], [x,y,z]=g.goal.map(v=>1000*v), k=s.rect.height/s.pose.span/1000
     const [px,py]=s.points[Math.round(g.u)]
     await m.move(px,py)
     await m.down()
     if(Math.abs(a[1]-y)>.1){
       await m.wheel(0,(y-a[1])*100/6)
       await page.waitForTimeout(95)
     }
     await m.move(px+(a[0]-x)*k,py+(a[2]-z)*k,{steps:4})
     await m.up()
   }
   await wait(Math.max(time,320))
   if(finish)await page.waitForTimeout(300)
   const state=await read(),g=state[h],{step,tip}=state.stats.mission
   const row={i,t:state.t,h,u:g?.u,goal:g?.goal.map(v=>Math.round(1000*v)),step,tip}
   result.moves.push(row)
   console.log(i,h,row.u,row.goal,step,tip)
   if([3,7,9,10,16].includes(i))await shot(test+'-'+i)
   i++
 }
 await wait(1280)
 if(finish)result.video=await finish()
 result.end=(await read()).stats.mission
 writeFileSync('results/R01/mouse-'+test+'.json',JSON.stringify(await page.evaluate(()=>ropeLog())))
 await shot(test+'-end')
 check(result.end.complete,id+' via mouse in '+mode)
 }
 if(test==='layers'){
   await page.setViewportSize({width:1366,height:620})
   await start('hybrid','free')
   await shot('compact-free')
   await click('options')
   await page.selectOption('#gripMode','rings')
   await page.locator('#keySet summary').click()
   await click('bindRight')
   await page.keyboard.press('u')
   await click('done')
   await page.reload()
   await click('prefs')
   check(await page.inputValue('#gripMode')==='rings','B persisted after reload')
   await click('done')
   await click('enter')
   await wait(300)
   await page.keyboard.press('u')
   check((await read()).stats.side==='Right','binding persisted after reload')
   await start('hybrid')
   const first=await read()
   await m.move(...first.points[15])
   await m.down()
   await m.move(first.points[15][0]+16,first.points[15][1])
   await m.down({button:'right'})
   await m.up({button:'right'})
   await m.up()
   await wait(200)
   check(!!(await read()).L,'right mouse retains a pull')
   await page.keyboard.press('Control+z')
   await wait(100)
   check(!(await read()).L,'undo acquisition')
   await m.click(...(await read()).points[15]);await wait(250)
   const s=await read()
   await m.click(...s.points[96]);await wait(180)
   const q=await read()
   const [px,py]=q.points[96],k=q.rect.height/q.pose.span/1000
   await m.move(px,py);await m.down();await m.wheel(0,-1500)
   await wait(720)
   await m.move(px-414*k,py-335*k,{steps:5});await m.up()
   await wait(1600)
   await click('dropLeft');await wait(250)
   const {points,x}=await read()
   let best=Infinity,hit
   for(let i=1;i<85;i++)for(let j=i+10;j<96;j++){
     const d=Math.hypot(points[i][0]-points[j][0],points[i][1]-points[j][1])
     if(d>=best)continue
     best=d
     hit={x:(points[i][0]+points[j][0])/2,y:(points[i][1]+points[j][1])/2,
       lower:x[3*i+1]<x[3*j+1]?i:j}
   }
   await click('pickLayer');await m.click(hit.x,hit.y)
   await page.waitForSelector('#layerList button')
   const opts=page.locator('#layerList button')
   result.labels=await opts.allTextContents()
   check(result.labels.length>=2,'two depth choices at the same crossing')
   await shot('layers')
   await opts.last().click()
   await wait(150)
   const after=await read()
   check(after.L&&after.R&&Math.abs(after.L.u-hit.lower)<1.5,'explicit layer can select the lower strand')
   await shot('lower')
 }
 if(test==='gestures'){
 const key=k=>page.keyboard.press(k)
 const pull=async (i,latch=false)=>{
   const [x,y]=(await read()).points[i]
   await m.move(x,y);await m.down();await m.move(x+30,y-20,{steps:3});await wait(100)
   if(latch)await key('Space')
   await m.up();await wait(120)
 }
 await start('hybrid','free')
 await shot('free')
 await pull(30)
 check(!(await read()).L,'C temporary pull releases')
 await pull(30,true)
 check(!!(await read()).L,'C Space retains a temporary pull')
 await click('options');await page.selectOption('#gripMode','rings');await click('done')
 await wait(140)
 check(!!(await read()).L,'switch C to B with retained point')
 await pull(70)
 let s=await read()
 check(s.L&&s.R,'B pull retains both points')
 await m.click(...s.points[47]);await wait(60)
 check((await read()).stats.side===s.stats.side&& (await read()).R.u===s.R.u,'third point rejected')
 await click('dropBoth');await wait(150)
 await click('tapMove')
 await m.click(...(await read()).points[40]);await wait(80)
 s=await read()
 const [x,y]=s.points[40]
 await m.move(x+30,y+10);await m.wheel(0,-100);await wait(150)
 const a=await read()
 check(Math.abs(a.L.goal[1]-s.L.goal[1]-.006)<1e-6,'world lift 6mm at oblique view')
 await page.keyboard.down('Shift');await m.wheel(0,-100);await page.keyboard.up('Shift')
 await wait(150)
 check(Math.abs((await read()).L.goal[1]-a.L.goal[1]-.0012)<1e-6,'fine lift 1.2mm')
 await key('2');await key('o');await key('f');await page.waitForTimeout(450)
 assert.deepEqual((await read()).pose,s.pose)
 check((await read()).stats.dragging,'camera locked during click to move')
 await m.click(x+30,y+10);await wait(60)
 check((await read()).L&&!(await read()).stats.dragging,'second click parks point')
 await click('tapMove');await key('2');await page.waitForTimeout(700)
 check((await read()).pose.dir[1]>.99,'camera unlocked between gestures')
 await m.move(670,400);s=await read();await m.wheel(0,-100);await page.waitForTimeout(500)
 check((await read()).pose.span<s.pose.span,'wheel outside drag zooms')
 await click('dropBoth');await wait(200);await key('Control+z');await wait(120)
 check(!!(await read()).L,'Ctrl+Z restores a released grip')
 await click('options');await page.selectOption('#gripMode','classic');await click('done')
 await wait(100)
 check(await page.isHidden('#gripDesk') && (await read()).L,'classic retained')
 await key('q');await key('r');await wait(100)
 check(!(await read()).L,'classic Q and R')
 await start('hybrid')
 for (const type of ['Escape','pointercancel','blur']){
   await m.move(...(await read()).points[15])
   await page.evaluate(()=>{
     window.probeState=()=>{
       const {physics,pose}=ropeSnapshot(), {r,contact:c}=JSON.parse(physics)
       return JSON.stringify([r.ticks,ropeBytes(),c.grip,c.right,ropeTiming().side,pose,ropeLog()])
     }
     window.addEventListener('pointerdown',e=>{
       window.preGesture=probeState();window.pointer=e.pointerId
     },{capture:true,once:true})
   })
   await m.down();await m.move(530,395,{steps:4});await wait(150)
   if(type==='blur')check(await page.evaluate(()=>ropeAudio().enabled),'audio running before blur')
   const restored=await page.evaluate(type=>{
     if(type==='Escape')window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',bubbles:true,cancelable:true}))
     if(type==='pointercancel')document.querySelector('#view canvas').dispatchEvent(new PointerEvent('pointercancel',{pointerId:pointer,bubbles:true}))
     if(type==='blur')window.dispatchEvent(new Event('blur'))
     return {matches:preGesture===probeState(),t:ropeTiming().ticks,pending:ropeTiming().pending}
   },type)
   result[type]=restored
   check(restored.matches&&!restored.pending,type+' restores x/v, time, grips, side, pose and recording')
   await m.up()
   if(type==='blur'){
     await page.waitForTimeout(500);check((await read()).stats.ticks===restored.t,'blur pauses and discards stale worker reply')
     result.pausedAudio=await page.evaluate(async()=>{
       const sensor=ropeAudioTap(),a=ropeAudio(),samples=new Float32Array(sensor.fftSize)
       let peak=0
       for(let i=0;i<12;i++){
         await new Promise(r=>requestAnimationFrame(r))
         sensor.getFloatTimeDomainData(samples)
         for(const v of samples)peak=Math.max(peak,Math.abs(v))
       }
       const tail=ropeAudio()
       return {peak,configured:a.settings.enabled,enabled:a.enabled,loaded:a.loaded,responses:tail.responses-a.responses,active:tail.active}
     })
     const sound=result.pausedAudio
     check(sound.configured&&!sound.enabled&&sound.loaded&&!sound.active&&!sound.responses&&sound.peak<0.0001,'no repeated voice or audible residual during pause')
     await click('unpause')
   }
   await wait(120)
 }
 }
 if(test==='smoke'){
 await start()
 await shot('start')
 let s=await read()
 await m.click(...s.points[15]);await wait(160)
 await m.click(...s.points[96]);await wait(160)
 s=await read()
 check(s.L&&s.R,'two retained')
 await m.move(...s.points[96]);await m.down()
 await m.wheel(0,-1500);await wait(350)
 await shot('height')
 await m.move(495,340,{steps:6});await wait(1100);await m.up()
 await shot('cross')
 s=await read()
 console.log(s.L?.u,s.R?.u,s.L?.goal,s.R?.goal,s.stats.mission.step)
 await click('dropRight');await wait(50)
 s=await read();check(s.L&&!s.R,'release just one')
 await click('undoGrip');await wait(60)
 s=await read();check(s.L&&s.R,'undo release')
 await page.setViewportSize({width:1366,height:620})
 await shot('compact')
 }
 check(!result.errors.length&&!result.requests.length,'offline and no page error')
} catch(e){console.error(e);result.errors.push(e.message);await shot(test+'-error'); process.exitCode=1}
finally {writeFileSync('results/R01/'+test+'.json',JSON.stringify(result,null,2));await browser.close()}
