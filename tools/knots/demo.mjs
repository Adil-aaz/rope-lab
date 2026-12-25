import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, offline: true })
  await page.goto(pathToFileURL('dist/Rope-04D.html').href + '?inspect&test')
  for (const id of ['K01', 'K02']) {
    await page.click('#train')
    await page.click('#' + id)
    await page.waitForFunction(() => window.ropeTiming().ticks > 500)
    const record = await page.evaluate(async (id) => {
      const destination = document.createElement('canvas')
      destination.width = 1280
      destination.height = 720
      const c = destination.getContext('2d')
      const render = document.querySelector('#view canvas'),
        guide = document.querySelector('#guidance')
      const stream = destination.captureStream(24),
        rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 2350000 }),
        chunks = []
      rec.ondataavailable = (e) => chunks.push(e.data)
      const done = new Promise((ok) => (rec.onstop = ok))
      rec.start()
      const frame = () => new Promise((r) => requestAnimationFrame(r))
      const start = performance.now()
      document.getElementById('fullDemo').click()
      let n = 0
      while (performance.now() - start < 60000) {
        await frame()
        c.drawImage(render, 0, 0, 1280, 720)
        c.drawImage(guide, 0, 0, 1280, 720)
        c.textAlign = 'center'
        c.fillStyle = '#130e09e8'
        c.fillRect(0, 603, 1280, 117)
        c.fillStyle = '#f6d9a6'
        c.font = '600 18px Segoe UI'
        c.fillText(
          'ROPE     /     ' + (id === 'K01' ? 'ПРОСТОЙ УЗЕЛ' : 'ВОСЬМЁРКА') + '     /     ЗАПИСЬ ДВИЖЕНИЯ',
          640,
          642,
        )
        c.fillStyle = '#fff5dc'
        c.font = '600 28px Segoe UI'
        c.fillText(document.getElementById('instruct').textContent, 640, 685)
        n++
        if (document.getElementById('togglePlay').textContent === 'Сначала') break
      }
      await new Promise((ok) => setTimeout(ok, 800))
      rec.stop()
      await done
      const blob = new Blob(chunks, { type: 'video/webm' })
      return {
        n,
        url: await new Promise((ok) => {
          const reader = new FileReader()
          reader.onload = () => ok(reader.result)
          reader.readAsDataURL(blob)
        }),
      }
    }, id)
    const bytes = Buffer.from(record.url.split(',')[1], 'base64')
    writeFileSync('artifacts/04D/' + id + '.webm', bytes)
    console.log(id, record.n, bytes.length)
    await page.click('#endPlay')
    await page.click('#back')
  }
} finally {
  await browser.close()
}
