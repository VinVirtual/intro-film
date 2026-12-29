// Records the demo media: the real page in Chrome, desktop and phone, one frame at a time.
// The page's clock is stopped and moved by hand, so the recording is smooth. It does not show the speed of any device.
//   node examples/orrin-quay/record.mjs
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from '../../cli/lib/browser.mjs'
import { ffmpeg } from '../../cli/lib/ffmpeg.mjs'
import { serve } from '../../cli/lib/serve.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const MEDIA = join(HERE, 'media')
const FRAMES = join(HERE, 'film/frames/record')
const FPS = 30
const REST = 1.6 // seconds on the finished page
const VIEWS = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }

rmSync(FRAMES, { recursive: true, force: true })
mkdirSync(MEDIA, { recursive: true })
const server = await serve(join(HERE, 'site'))
const browser = await launch()

async function record(name, viewport) {
  const folder = join(FRAMES, name)
  mkdirSync(folder, { recursive: true })
  const phone = name === 'phone'
  const context = await browser.newContext({ viewport, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone })
  const page = await context.newPage()
  // The film has to survive a slow recording machine: no time limit while it is being looked at.
  await page.addInitScript(() => {
    let film
    Object.defineProperty(window, 'introFilm', { get: () => film, set(value) {
      film = value
      Object.assign(film.options.times, { startMs: 60000, stallMs: 600000, maxMs: 900000 })
    } })
  })
  await page.clock.install()
  await page.goto(`${server.url}?film=play`)
  await page.waitForFunction(() => window.introFilm?.phase === 'playing', null, { timeout: 30000, polling: 100 })
  await page.clock.pauseAt(new Date(Date.now() + 1000))
  const seconds = await page.evaluate(() => {
    const video = document.querySelector('[data-film-stage] video')
    video.pause()
    return video.duration
  })
  let n = 0
  const shoot = async (more = {}) => {
    const picture = await page.screenshot({ type: 'jpeg', quality: 92, ...more })
    writeFileSync(join(folder, `${String(n++).padStart(4, '0')}.jpg`), picture)
  }
  const last = Math.round(seconds * FPS)
  for (let i = 0; i < last; i++) {
    await page.evaluate((t) => new Promise((ok) => {
      const video = document.querySelector('[data-film-stage] video')
      video.addEventListener('seeked', () => ok(video.dispatchEvent(new Event('timeupdate'))), { once: true })
      video.currentTime = t
    }), i / FPS + 0.001)
    await page.clock.runFor(5)
    await page.waitForTimeout(40) // the decoded picture needs a moment to reach the screen
    await shoot()
  }
  // The handover: stop its animations and move them by hand.
  await page.evaluate(() => {
    document.querySelector('[data-film-stage] video').dispatchEvent(new Event('ended'))
    window.moves = document.getAnimations()
    for (const move of window.moves) move.pause()
  })
  const length = await page.evaluate(() => Math.max(...window.moves.map((m) => m.effect.getComputedTiming().endTime)))
  for (let ms = 0; ms < length; ms += 1000 / FPS) {
    await page.evaluate((t) => { for (const m of window.moves) m.currentTime = Math.min(t, m.effect.getComputedTiming().endTime) }, ms)
    await shoot()
  }
  await page.clock.runFor(1500)
  for (let i = 0; i < REST * FPS; i++) await shoot()
  await context.close()
  return { folder, frames: n }
}

try {
  const desktop = await record('desktop', VIEWS.desktop)
  const phone = await record('phone', VIEWS.phone)
  console.log(`${desktop.frames} and ${phone.frames} frames`)
  const input = (r) => ['-framerate', String(FPS), '-i', join(r.folder, '%04d.jpg')]
  const layout = '[0:v]scale=1216:760:flags=lanczos[d];[1:v]scale=-2:760:flags=lanczos[p];color=0xd9ddd6:s=1680x840:r=30[bg];[bg][d]overlay=40:40[a];[a][p]overlay=W-w-32:40:shortest=1'
  for (const [name, frame] of [['film', 8], ['page', desktop.frames - 1]]) copyFileSync(join(desktop.folder, `${String(frame).padStart(4, '0')}.jpg`), join(MEDIA, `${name}.jpg`))
  const film = join(MEDIA, 'orrin-quay.mp4')
  await ffmpeg([...input(desktop), ...input(phone), '-i', join(HERE, 'site/intro-film/wide-h264.mp4'), '-filter_complex', `${layout},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]`,
    '-map', '[v]', '-map', '2:a?', '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', film])
  await ffmpeg(['-ss', '3', '-i', film, '-vf', 'fps=12,scale=1000:-2:flags=lanczos', '-c:v', 'libwebp', '-loop', '0', '-quality', '62', '-compression_level', '6', '-an', join(MEDIA, 'handover.webp')])
} finally {
  await browser.close()
  await server.close()
}
