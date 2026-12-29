// One master film in; both shapes, both codecs, posters, last frames and film.json out.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cropFor, outputSize } from './crop.mjs'
import { ffmpeg, findFfmpeg, probe } from './ffmpeg.mjs'
import { readMp4 } from './mp4.mjs'

export const SHAPES = { wide: { width: 1920, height: 1080 }, tall: { width: 1080, height: 1920 } }
export const BUDGET = 1_500_000
const MAX_SECONDS = 15
const MAX_FPS = 30

// crf: where to start and where quality stops being acceptable. halves: how many steps cut the size in half, roughly.
const CODECS = {
  av1: { crf: 28, worst: 50, halves: 9, args: (crf) => ['-c:v', 'libsvtav1', '-preset', '5', '-crf', crf, '-g', '300'] },
  h264: { crf: 21, worst: 33, halves: 5.5, args: (crf) => ['-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-crf', crf, '-g', '300'] },
}
const TAGS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv']

/** The next quality to try after a file came out too big. */
export function nextCrf(codec, crf, bytes, budget) {
  const { worst, halves } = CODECS[codec]
  if (crf >= worst) return null
  return Math.min(worst, crf + Math.max(1, Math.ceil(Math.log2(bytes / budget) * halves)))
}

function pictureFilter(crop, size, info) {
  const matrix = info.tagged ? 'auto' : 'bt709' // an HD film without colour tags is bt709; ffmpeg would guess otherwise
  return `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y},scale=${size.width}:${size.height}:flags=lanczos:in_color_matrix=${matrix}`
}

export async function encode(master, out, options = {}) {
  const { budget = BUDGET, safe, focus = {}, sizes = {}, masters = {}, sound = true, shapes: wanted = ['wide', 'tall'], log = () => {} } = options
  const run = { binary: options.binary || findFfmpeg() }
  mkdirSync(out, { recursive: true })
  const film = { version: 1, id: '', seconds: 0, sound: false, ground: '', budget, shapes: {} }
  const hash = createHash('sha256')

  for (const name of wanted) {
    const file = masters[name] || master
    const info = await probe(file, run)
    if (info.seconds > MAX_SECONDS) throw new TypeError(`The film is ${info.seconds.toFixed(1)} s long. An opening film may take ${MAX_SECONDS} s at most; 4 to 8 works best.`)
    if (info.hdr) log('  note: this is an HDR film. Convert it to normal range first, or its colours will look washed out.')
    const target = sizes[name] || SHAPES[name]
    const crop = cropFor(info, target.width / target.height, { safe, focus: focus[name] })
    const size = outputSize(crop, target)
    if (crop.lost > 0) log(`  note: ${name} cannot show ${Math.round(crop.lost * 100)}% of the safe area. Make the area smaller, or give this shape its own film.`)
    if (size.width < target.width) log(`  note: ${name} comes out at ${size.width}x${size.height}, because the master holds no more than that.`)
    const filter = pictureFilter(crop, size, info)
    const fps = Math.min(options.fps || MAX_FPS, info.fps)
    const shape = { ...size, crop, poster: `${name}-first.webp`, last: `${name}-last.webp`, tiny: '', sources: [] }

    const still = [',format=bgra', '-frames:v', '1', '-f', 'image2', '-update', '1', '-c:v', 'libwebp']
    await ffmpeg(['-i', file, '-vf', filter + still[0], ...still.slice(1), '-quality', '80', join(out, shape.poster)], run)
    // The last frame: decode the end and keep overwriting one picture.
    await ffmpeg(['-sseof', '-0.6', '-i', file, '-vf', `${filter},format=bgra`, '-f', 'image2', '-update', '1', '-c:v', 'libwebp', '-quality', '86', join(out, shape.last)], run)
    const tiny = await ffmpeg(['-i', join(out, shape.poster), '-vf', `scale=${size.width > size.height ? '32:-2' : '-2:32'}:flags=area`, '-c:v', 'libwebp', '-quality', '50', '-f', 'image2pipe', '-'], run)
    shape.tiny = `data:image/webp;base64,${tiny.out.toString('base64')}`
    if (!film.ground) {
      const { out: rgb } = await ffmpeg(['-i', join(out, shape.poster), '-vf', 'scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', '-'], run)
      film.ground = `#${rgb.subarray(0, 3).toString('hex')}`
    }

    for (const codec of Object.keys(CODECS)) {
      const src = `${name}-${codec}.mp4`
      const path = join(out, src)
      const audio = sound && info.audio ? ['-c:a', 'aac', '-b:a', '96k', '-ac', '2'] : ['-an']
      let { crf } = CODECS[codec]
      for (;;) {
        const picture = `${filter}:out_color_matrix=bt709:out_range=tv,fps=${fps},format=yuv420p`
        await ffmpeg(['-i', file, '-vf', picture, ...CODECS[codec].args(String(crf)), ...TAGS, ...audio, '-map_metadata', '-1', '-movflags', '+faststart', path], run)
        const bytes = statSync(path).size
        log(`  ${src.padEnd(14)} ${size.width}x${size.height}  crf ${crf}  ${(bytes / 1e6).toFixed(2)} MB${bytes > budget ? '  over budget, again' : ''}`)
        if (bytes <= budget) break
        crf = nextCrf(codec, crf, bytes, budget)
        if (crf === null) throw new Error(`${src} does not fit in ${(budget / 1e6).toFixed(2)} MB at a quality worth showing. Shorten the film, use a smaller size, or raise --budget.`)
      }
      const data = readFileSync(path)
      const facts = readMp4(data)
      if (!facts.faststart) throw new Error(`${src} would have to download completely before it starts`)
      hash.update(data)
      film.seconds = Math.max(film.seconds, Math.round(facts.seconds * 100) / 100)
      film.sound ||= facts.audio
      shape.sources.push({ src, type: 'video/mp4', codec: facts.codec, bytes: data.length, bitrate: Math.round((data.length * 8) / facts.seconds), fps, crf })
    }
    film.shapes[name] = shape
  }
  await drawCrops(master, film, safe, join(out, 'crops.jpg'), run)
  film.id = hash.digest('hex').slice(0, 10)
  writeFileSync(join(out, 'film.json'), JSON.stringify(film, null, 2) + '\n')
  return film
}

/** A picture of the master with both crops and the safe area drawn on it, so a person can judge them. */
async function drawCrops(master, film, safe, file, run) {
  const colours = { wide: '0xffb000', tall: '0x00c8ff' }
  const box = (x, y, w, h, colour, t) => `drawbox=x=${Math.round(x)}:y=${Math.round(y)}:w=${Math.round(w)}:h=${Math.round(h)}:color=${colour}:t=${t}`
  const info = await probe(master, run)
  const line = Math.max(2, Math.round(info.width / 240))
  const boxes = Object.entries(film.shapes).map(([name, { crop }]) => box(crop.x, crop.y, crop.width, crop.height, colours[name], line))
  if (safe) boxes.push(box(safe.x * info.width, safe.y * info.height, safe.w * info.width, safe.h * info.height, '0xffffff', Math.ceil(line / 2)))
  await ffmpeg(['-ss', (info.seconds * 0.6).toFixed(2), '-i', master, '-vf', `${boxes.join(',')},scale=800:-2`, '-frames:v', '1', '-update', '1', '-q:v', '4', file], run)
}

/** film.json, checked: it is written into a web page, so nothing in it is taken on trust. */
export function readFilm(folder) {
  const path = join(folder, 'film.json')
  if (!existsSync(path)) throw new TypeError(`No film.json in ${folder}. Run: intro-film encode <master> --out ${folder}`)
  let film
  try {
    film = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new TypeError(`${path} is not valid JSON`)
  }
  const shapes = Object.entries(film.shapes || {})
  if (!shapes.length) throw new TypeError(`${path} names no shapes`)
  const plain = /^[\w-]+(\.[\w-]+)+$/ // a file name in the same folder, never a path
  for (const [name, shape] of shapes) {
    if (!Object.hasOwn(SHAPES, name)) throw new TypeError(`Unknown shape in film.json: ${name}`)
    if (!(shape.width > 0 && shape.height > 0) || !shape.sources?.length) throw new TypeError(`${name} in film.json has no size or no files`)
    if (shape.tiny && !/^data:image\/webp;base64,[\w+/=]+$/.test(shape.tiny)) throw new TypeError(`${name}.tiny in film.json is not a small WebP picture`)
    for (const file of [shape.poster, shape.last, ...shape.sources.map((s) => s.src)]) {
      if (!plain.test(file || '')) throw new TypeError(`film.json names a file that is not in its folder: ${file}`)
      if (!existsSync(join(folder, file))) throw new TypeError(`Missing file: ${join(folder, file)}`)
    }
  }
  return film
}
