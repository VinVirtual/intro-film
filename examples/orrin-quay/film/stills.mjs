// Renders the pictures the page uses: four moments cut from the film, and the brushed edge of the sheet.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { launch } from '../../../cli/lib/browser.mjs'
import { serve } from '../../../cli/lib/serve.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const IMAGES = fileURLToPath(new URL('../site/img/', import.meta.url))
// name: [time in the film, x, y, width, height in the 1920 square, width of the picture]
const CUTS = {
  lay: [0.95, 440, 330, 960, 1280, 900],
  wait: [1.75, 480, 560, 560, 560, 700],
  lift: [3.95, 640, 640, 560, 560, 700],
  wash: [4.35, 420, 300, 1180, 1180, 1100],
}

/** Runs in the page. Hundreds of thin lines, like the hairs of a wide brush: full in the middle, broken at the ends. */
function brush() {
  const [w, h] = [1200, 960]
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const strokes = Array.from({ length: 9 }, () => [rnd() * 0.022, rnd() * 0.03])
  const [top, bottom] = [14, h - 14]
  for (let y = top; y < bottom; y += 1.5) {
    const place = ((y - top) / (bottom - top)) * strokes.length
    const [left, right] = strokes[Math.min(strokes.length - 1, Math.floor(place))]
    const rounded = Math.abs((place % 1) - 0.5) ** 3 * 0.09 // each stroke ends in a soft curve
    const edge = Math.min(y - top, bottom - y)
    const thin = edge < 9 ? rnd() * 0.5 : 0
    ctx.globalAlpha = edge < 9 ? 0.35 + rnd() * 0.65 : 1
    const from = (left + rounded + rnd() * 0.006 + thin * rnd() * 0.3) * w
    const to = (1 - right - rounded - rnd() * 0.012 - thin * rnd() * 0.4) * w
    ctx.fillRect(from, y, to - from, 2.4)
    if (rnd() < 0.5) {
      ctx.globalAlpha = 0.5
      ctx.fillRect(to, y, rnd() ** 2 * 0.022 * w, 1.4)
      ctx.fillRect(from - rnd() ** 2 * 0.014 * w, y, 20, 1.2)
    }
  }
  return canvas
}

const server = await serve(HERE)
const browser = await launch(['--enable-unsafe-swiftshader', '--use-angle=swiftshader'])
try {
  const page = await browser.newPage()
  await page.goto(server.url)
  await page.waitForFunction(() => document.title === 'ready', null, { timeout: 120000 })
  const save = (name, address) => writeFileSync(`${IMAGES}${name}.webp`, Buffer.from(address.split(',')[1], 'base64'))
  for (const [name, cut] of Object.entries(CUTS)) {
    const address = await page.evaluate(([t, x, y, w, h, wide]) => {
      window.frame(t, 'image/jpeg')
      const canvas = document.createElement('canvas')
      canvas.width = wide
      canvas.height = Math.round((wide * h) / w)
      canvas.getContext('2d').drawImage(document.getElementById('film'), x, y, w, h, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/webp', 0.8)
    }, cut)
    save(name, address)
  }
  const mask = await page.evaluate(`(async () => {
    const blob = await (${brush})().convertToBlob({ type: 'image/webp', quality: 0.8 })
    return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob) })
  })()`)
  save('brush', mask)
} finally {
  await browser.close()
  await server.close()
}
