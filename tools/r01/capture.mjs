import {writeFileSync} from 'node:fs'

// Record the test page only. Draw the pointer on the recording canvas,
// never on the game canvas. Source sound is the existing master mix.
export async function capture(page) {
  await page.waitForFunction(()=>window.ropeAudioTap()?.context.state==='running')
  await page.evaluate(() => {
    const canvas=document.createElement('canvas')
    canvas.width=innerWidth
    canvas.height=innerHeight
    const ctx=canvas.getContext('2d'),stream=canvas.captureStream(18)
    const tap=ropeAudioTap(),out=tap.context.createMediaStreamDestination()
    tap.connect(out)
    stream.addTrack(out.stream.getAudioTracks()[0])
    let x=-40,y=-40,down=false
    for(const name of ['pointerdown','pointermove','pointerup']) addEventListener(name,e=>{
      x=e.clientX;y=e.clientY;down=!!e.buttons
    },true)
    const rec=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8,opus',videoBitsPerSecond:3200000})
    const chunks=[]
    rec.ondataavailable=e=>chunks.push(e.data)
    window.addImage=async data=>{
      const img=new Image()
      img.src='data:image/jpeg;base64,'+data
      await img.decode()
      ctx.drawImage(img,0,0)
      ctx.beginPath();ctx.arc(x,y,down?9:6,0,Math.PI*2)
      ctx.fillStyle=down?'#ffb44d':'#fff7d6'
      ctx.strokeStyle='#281a11';ctx.lineWidth=2
      ctx.fill();ctx.stroke()
    }
    window.finishVideo=()=>new Promise(resolve=>{
      rec.onstop=()=>{
        tap.disconnect(out)
        stream.getTracks().forEach(t=>t.stop())
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result.split(',')[1])
        reader.readAsDataURL(new Blob(chunks,{type:'video/webm'}))
      }
      rec.stop()
    })
    rec.start(1000)
  })
  let active=true,frames=0
  const t=performance.now()
  const pump=(async()=>{
    while(active){
      const img=await page.screenshot({type:'jpeg',quality:88})
      await page.evaluate(data=>window.addImage(data),img.toString('base64'))
      frames++
      await page.waitForTimeout(35)
    }
  })()
  return async()=>{
    await page.waitForTimeout(1500)
    active=false
    await pump
    const duration=(performance.now()-t)/1000
    const payload=await page.evaluate(()=>window.finishVideo())
    const bytes=Buffer.from(payload,'base64')
    writeFileSync('artifacts/R01/R01.webm',bytes)
    return {frames,duration,bytes:bytes.length}
  }
}
