// Renders the master film: headless Chrome draws each frame, ffmpeg joins them with the sound.
//   node examples/orrin-quay/film/render.mjs            the whole film, to film/master.mp4
//   node examples/orrin-quay/film/render.mjs --at 0,2   single frames, to film/frames/
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from '../../../cli/lib/browser.mjs'
import { findFfmpeg } from '../../../cli/lib/ffmpeg.mjs'
import { serve } from '../../../cli/lib/serve.mjs'
import { makeSound } from './sound.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const FPS = 30
const at = process.argv[process.argv.indexOf('--at') + 1]
const single = process.argv.includes('--at') ? at.split(',').map(Number) : null

const server = await serve(HERE)
const browser = await launch(['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } })
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(server.url)
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 120000 })
  const shot = async (t) => Buffer.from((await page.evaluate((x) => window.frame(x), t)).split(',')[1], 'base64')
  const frames = join(HERE, 'frames')
  mkdirSync(frames, { recursive: true })
  if (single) {
    for (const t of single) writeFileSync(join(frames, `${t.toFixed(2)}.png`), await shot(t))
  } else {
    const seconds = await page.evaluate(() => window.SECONDS)
    const wav = join(frames, 'sound.wav')
    writeFileSync(wav, makeSound(seconds))
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-i', wav]
    const picture = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '14']
    const tags = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv']
    const ff = spawn(findFfmpeg(), [...args, ...picture, ...tags, '-c:a', 'aac', '-b:a', '160k', '-shortest', join(HERE, 'master.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] })
    const closed = new Promise((ok, no) => ff.on('close', (code) => (code ? no(new Error(`ffmpeg ended with ${code}`)) : ok())))
    const count = Math.round(seconds * FPS)
    for (let i = 0; i < count; i++) {
      // The last frame is the finished print, exactly.
      const png = await shot((i / (count - 1)) * seconds)
      if (!ff.stdin.write(png)) await new Promise((ok) => ff.stdin.once('drain', ok))
      if (i % 24 === 0) console.log(`frame ${i} of ${count}`)
    }
    ff.stdin.end()
    await closed
  }
} finally {
  await browser.close()
  await server.close()
}
