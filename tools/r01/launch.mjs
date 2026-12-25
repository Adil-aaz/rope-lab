import { preview } from 'vite'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { writeFileSync,readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const server=await preview({preview:{host:'127.0.0.1',port:0,open:false}})
let browser
try{
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  const url=origin+'/Rope-R01.html'
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:1366,height:768}})
  const errors=[],external=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const u=route.request().url()
    if(!/^https?:/.test(u)||new URL(u).origin===origin)return route.continue()
    external.push(new URL(u).hostname)
    return route.abort()
  })
  const bytes=await (await page.request.get(url,{maxRedirects:0})).body()
  const response=await page.goto(url)
  assert.ok(bytes.equals(readFileSync('artifacts/R01/Rope-R01.html')))
  await page.waitForSelector('#train')
  await page.screenshot({path:'artifacts/R01/menu.jpg',quality:90})
  assert.match(await page.locator('.edition').innerText(),/R01/)
  await page.click('#train')
  await page.click('#K01')
  await page.waitForSelector('#gripDock')
  await page.waitForTimeout(850)
  const status=response.status()
  assert.equal(status,200)
  // Never allow an off-origin dependency. Distinguish a blocked request
  // inserted by the local HTTP filter from one in the distributed file.
  const blocked=external.splice(0)
  for(const host of blocked){
    assert.ok(host.endsWith('.kaspersky-labs.com')&&!bytes.includes(host))
  }
  await page.context().setOffline(true)
  await page.goto(pathToFileURL('artifacts/R01/Rope-R01.html').href)
  await page.click('#train')
  await page.click('#K01')
  await page.waitForSelector('#gripDock')
  await page.waitForTimeout(850)
  assert.deepEqual({errors,external},{errors:[],external:[]})
  writeFileSync('results/R01/launch.json',JSON.stringify({status,blockedHttpFilterRequests:blocked.length,
    fileRequests:external,errors,sha256:createHash('sha256').update(bytes).digest('hex')},null,2))
  console.log('HTTP and offline K01 opened without test flags',blocked.length,'filter requests blocked')
}finally{
  await browser?.close()
  await server.close()
}
