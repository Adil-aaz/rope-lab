import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
const b = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const p = await b.newPage({ offline: true })
  for (const k of ['K01', 'K02']) {
    await p.goto(pathToFileURL('artifacts/04D/' + k + '.webm').href)
    await p.waitForSelector('video')
    console.log(
      k,
      await p.evaluate(async () => {
        const v = document.querySelector('video')
        v.muted = true
        await v.play()
        v.playbackRate = 12
        await new Promise((ok, bad) => {
          v.onended = ok
          v.onerror = bad
          setTimeout(() => bad(Error('timeout')), 14500)
        })
        return {
          seconds: v.duration,
          width: v.videoWidth,
          height: v.videoHeight,
          frames: v.getVideoPlaybackQuality().totalVideoFrames,
        }
      }),
    )
    await p.screenshot({ path: 'dist/' + k + '-movie.jpg' })
  }
} finally {
  await b.close()
}
