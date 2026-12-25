import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { replay } from '../../src/physics/session.ts'
import { classify } from '../../src/lessons/validator.ts'
import assert from 'node:assert/strict'
const file='dist/Rope-R01.html',sha=b=>createHash('sha256').update(b).digest('hex')
const out='results/R01/',read=name=>JSON.parse(readFileSync(out+name+'.json'))
const html=readFileSync(file,'utf8')
assert.ok(html.includes('class="edition">R01 <i>'))
// The only change from the browser regression build is the edition label.
const prior=sha(Buffer.from(html.replace('class="edition">R01 <i>','class="edition">04D <i>')))
const results={hash:sha(readFileSync(file)),prior,checks:[],replays:[]}
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const page=await browser.newPage({offline:true,viewport:{width:1366,height:768}})
  const movie='artifacts/R01/R01.webm'
  await page.goto(pathToFileURL(movie).href)
  await page.waitForSelector('video')
  results.movie=await page.evaluate(async()=>{
    const v=document.querySelector('video')
    v.muted=true
    await v.play()
    v.playbackRate=5
    await new Promise((ok,bad)=>{
      v.onended=ok
      v.onerror=bad
      setTimeout(()=>bad(Error('playback timeout')),30000)
    })
    return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,frames:v.getVideoPlaybackQuality().totalVideoFrames}
  })
  const bytes=readFileSync(movie)
  results.movie.sha=sha(bytes)
  results.movie.peak=await page.evaluate(async data=>{
    const context=new AudioContext()
    const buffer=await context.decodeAudioData(Uint8Array.from(atob(data),n=>n.charCodeAt(0)).buffer)
    let peak=0
    for(const sample of buffer.getChannelData(0))peak=Math.max(peak,Math.abs(sample))
    await context.close()
    return peak
  },bytes.toString('base64'))
  console.log(results.movie)
  assert.ok(results.movie.frames>60 && results.movie.peak>.0001)
  await page.goto(pathToFileURL(file).href+'?inspect&test')
  for(const name of ['smoke','gestures','hybrid','rings','K02','demo']){
    const row=read(name)
    assert.ok([results.hash,prior].includes(row.hash))
    assert.ok(!row.requests.length&&!row.errors.length)
    results.checks.push(...row.checks)
    if(!row.moves)continue
    const log=read('mouse-'+name)
    const {r,c}=replay(log), target=name==='K02'?name:'K01'
    const w=await page.evaluate(log=>ropeReplay(log),log)
    const hash=sha(Buffer.concat([new Uint8Array(r.x.buffer),new Uint8Array(r.v.buffer)]))
    assert.equal(w.ticks,log.end)
    assert.deepEqual(w.x,Array.from(r.x))
    assert.deepEqual(w.v,Array.from(r.v))
    const status=classify(r.x,target).status
    console.log(name,status,r.ticks,c.retries)
    assert.equal(status,'CORRECT')
    assert.ok(!c.grip&&!c.right)
    results.replays.push({name,status,end:r.ticks,retries:c.retries,hash})
  }
  writeFileSync(out+'verify.json',JSON.stringify(results,null,2))
}finally{await browser.close()}
