import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { cropFor, outputSize, parseBytes, parseFocus, parseSafe, parseSize } from '../cli/lib/crop.mjs'
import { nextCrf, readFilm } from '../cli/lib/encode.mjs'
import { ffmpeg, findFfmpeg, parseProbe } from '../cli/lib/ffmpeg.mjs'
import { boxes, readMp4 } from '../cli/lib/mp4.mjs'
import { bodyBlock, headBlock, insertFilm } from '../cli/lib/page.mjs'
import { byteRange, resolveFile, serve } from '../cli/lib/serve.mjs'
import { checkOptions, cspHash, findSnippets, limitFor, makeSnippet, pageOptions } from '../cli/lib/snippet.mjs'
import { FILM } from './helpers.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const cli = (...args) => spawnSync(process.execPath, [join(ROOT, 'cli/main.mjs'), ...args], { encoding: 'utf8', timeout: 60000 })
let dir
before(() => {
  mkdirSync(join(ROOT, '.scratch'), { recursive: true })
  dir = mkdtempSync(join(ROOT, '.scratch/test-'))
})
after(() => rmSync(dir, { recursive: true, force: true }))

// Crops

test('crops: the largest of each shape, inside the master, on even pixels', () => {
  const square = { width: 1920, height: 1920 }
  assert.deepEqual(cropFor(square, 16 / 9), { x: 0, y: 420, width: 1920, height: 1080, lost: 0 })
  assert.deepEqual(cropFor(square, 9 / 16), { x: 420, y: 0, width: 1080, height: 1920, lost: 0 })
})

test('crops follow the safe area, and stop at the edge', () => {
  const hd = { width: 1920, height: 1080 }
  const crop = cropFor(hd, 9 / 16, { safe: { x: 0.6, y: 0, w: 0.3, h: 1 } })
  assert.equal(crop.x, 1136)
  assert.equal(crop.lost, 0)
  assert.equal(cropFor(hd, 9 / 16, { focus: [1, 0.5] }).x + 608, 1920)
})

test('crops say how much of the safe area is lost', () => {
  assert.equal(cropFor({ width: 1920, height: 1080 }, 9 / 16, { safe: { x: 0, y: 0, w: 1, h: 1 } }).lost, 0.683)
})

test('a small master is not blown up', () => {
  assert.deepEqual(outputSize({ width: 640, height: 360 }, { width: 1920, height: 1080 }), { width: 640, height: 360 })
  assert.deepEqual(outputSize({ width: 3840, height: 2160 }, { width: 1920, height: 1080 }), { width: 1920, height: 1080 })
})

test('sizes, budgets and areas: good ones are read, odd ones are refused', () => {
  assert.equal(parseBytes('1.5M'), 1_500_000)
  assert.equal(parseBytes('900k'), 900_000)
  assert.deepEqual(parseSize('1280x720'), { width: 1280, height: 720 })
  for (const bad of ['0', '-1M', 'lots', '']) assert.throws(() => parseBytes(bad), TypeError)
  for (const bad of ['1280', '1x1', '1280x720;ls']) assert.throws(() => parseSize(bad, '--wide-size'), TypeError)
  for (const bad of ['0.5', '0.5,0.5,0.6,0.5', '0,0,2,1', 'a,b,c,d']) assert.throws(() => parseSafe(bad), TypeError)
  assert.throws(() => parseFocus('0.5,1.5', '--tall-focus'), /--tall-focus/)
})

test('over budget: a coarser setting each time, and an end to it', () => {
  assert.equal(nextCrf('h264', 21, 3e6, 1.5e6), 27)
  assert.equal(nextCrf('h264', 21, 1.51e6, 1.5e6), 22)
  assert.equal(nextCrf('av1', 45, 9e6, 1.5e6), 50)
  assert.equal(nextCrf('av1', 50, 9e6, 1.5e6), null)
})

// Reading films

test('what ffmpeg prints about a film', () => {
  const log = `Duration: 00:00:06.40, start: 0.000000, bitrate: 1 kb/s
  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 900 kb/s, 29.97 fps, 30 tbr
  Stream #0:1[0x2](und): Audio: aac (LC)`
  assert.deepEqual(parseProbe(log), { width: 1920, height: 1080, fps: 29.97, seconds: 6.4, audio: true, tagged: true, hdr: false })
  const turned = parseProbe(`${log}\n  displaymatrix: rotation of -90.00 degrees`)
  assert.deepEqual([turned.width, turned.height], [1080, 1920])
  assert.throws(() => parseProbe('Invalid data found'), /not a film/)
})

test('broken MP4 data is refused, not guessed at', () => {
  assert.throws(() => readMp4(Buffer.from('not a film at all')), /not a complete MP4/)
  const huge = Buffer.alloc(16)
  huge.writeUInt32BE(0xffffffff, 0)
  huge.write('moov', 4)
  assert.deepEqual(boxes(huge), [])
  const empty = Buffer.alloc(8)
  assert.equal(boxes(empty).length, 1)
})

// Options and the snippet

test('options: mistakes are named', () => {
  for (const [bad, message] of [
    [{ onec: 'visitor' }, /Unknown option: onec/],
    [{ once: 'daily' }, /once must be/],
    [{ ready: true }, /ready must be/],
    [{ times: { maxMs: 90000 } }, /times.maxMs must be/],
    [{ times: { max: 1 } }, /Unknown time/],
    [{ skip: 5 }, /skip must be text/],
    [[], /must be an object/],
  ]) assert.throws(() => checkOptions(bad), message)
})

test('the hard limit follows the length of the film and cannot be shorter than it', () => {
  assert.equal(limitFor(6.4), 10400)
  assert.equal(limitFor(60), 20000)
  assert.equal(pageOptions(FILM).times.maxMs, 10000)
  assert.throws(() => pageOptions(FILM, { times: { maxMs: 3000 } }), /shorter than the film/)
})

test('options cannot break out of the script tag', () => {
  const code = makeSnippet(pageOptions(FILM, { key: '</script><script>alert(1)</script>\u2028' }))
  assert.ok(!/<\/?script/i.test(code) && !code.includes('\u2028'))
  assert.ok(!code.includes('__INTRO_FILM_OPTIONS__'))
})

test('texts are escaped in the markup', () => {
  const html = bodyBlock({ skip: '<img src=x onerror=alert(1)>', name: '" onclick="x' }, 'intro-film/')
  assert.ok(!html.includes('<img'))
  assert.match(html, /aria-label="&quot; onclick=&quot;x"/)
})

test('the hash belongs to the exact text of the snippet in the page', () => {
  const code = makeSnippet(pageOptions(FILM))
  const page = insertFilm('<html><head></head><body></body></html>', { head: headBlock(code, ''), body: bodyBlock({}, '') })
  assert.deepEqual(findSnippets(page).map((s) => s.hash), [cspHash(code)])
})

// Writing into a page

const PAGE = '<!doctype html><html><head>\n<!-- <body> is below --><meta charset="utf-8"><title>x</title></head><body class="a">\n<main>hello</main></body></html>'
const BLOCKS = { head: headBlock('introFilm', 'intro-film/'), body: bodyBlock({}, 'intro-film/') }

test('the film goes after the charset and first in the body, and a second run replaces it', () => {
  const once = insertFilm(PAGE, BLOCKS)
  assert.ok(once.indexOf('charset') < once.indexOf('intro-film head') && once.indexOf('intro-film head') < once.indexOf('<title>'))
  assert.match(once, /<body class="a">\s*<!-- intro-film body -->/)
  assert.equal(insertFilm(once, BLOCKS), once)
  const changed = insertFilm(once, { ...BLOCKS, body: bodyBlock({ skip: 'Costs $& more' }, 'intro-film/') })
  assert.equal(changed.split('data-film-skip').length, 2)
  assert.ok(changed.includes('Costs $&amp; more'))
})

test('a page without a body tag is refused', () => assert.throws(() => insertFilm('<p>hello', BLOCKS), /no <head>/))

// film.json comes from a folder that may not be ours

test('film.json: paths, missing files and strange pictures are refused', () => {
  const folder = join(dir, 'film')
  mkdirSync(folder)
  const write = (change) => {
    const film = structuredClone(FILM)
    change(film.shapes.wide)
    writeFileSync(join(folder, 'film.json'), JSON.stringify(film))
  }
  for (const s of Object.values(FILM.shapes)) for (const f of [s.poster, s.last, ...s.sources.map((x) => x.src)]) writeFileSync(join(folder, f), 'x')
  write(() => {})
  assert.equal(readFilm(folder).id, 'abc123')
  write((s) => (s.poster = '../../secret.webp'))
  assert.throws(() => readFilm(folder), /not in its folder/)
  write((s) => (s.sources[0].src = 'gone.mp4'))
  assert.throws(() => readFilm(folder), /Missing file/)
  write((s) => (s.tiny = 'data:image/webp;base64,AA"),url(https://x.example/'))
  assert.throws(() => readFilm(folder), /not a small WebP/)
  assert.throws(() => readFilm(dir), /No film.json/)
})

test('init writes the files and the page; a page outside the site is refused', () => {
  const site = join(dir, 'site')
  mkdirSync(site)
  writeFileSync(join(site, 'index.html'), PAGE)
  writeFileSync(join(dir, 'outside.html'), PAGE)
  const folder = join(dir, 'film')
  writeFileSync(join(folder, 'film.json'), JSON.stringify(FILM))
  const good = cli('init', site, '--film', folder, '--page', 'index.html', '--options', '{"once":"session","text":"A sheet turns blue."}')
  assert.equal(good.status, 0, good.stderr)
  for (const f of ['intro-film.js', 'intro-film.css', 'wide-av1.mp4', 'tall-first.webp']) assert.ok(existsSync(join(site, 'intro-film', f)), f)
  const html = readFileSync(join(site, 'index.html'), 'utf8')
  assert.match(html, /A sheet turns blue\./)
  assert.ok(good.stdout.includes(findSnippets(html)[0].hash))
  assert.equal(cli('hash', join(site, 'index.html')).stdout.trim(), findSnippets(html)[0].hash)
  assert.equal(cli('init', site, '--film', folder, '--page', '../outside.html').status, 2)
  assert.equal(readFileSync(join(dir, 'outside.html'), 'utf8'), PAGE)
  assert.equal(cli('init', site, '--film', folder, '--base', 'x" onload="y/').status, 2)
})

test('wrong use: exit code 2 and one clear line', () => {
  for (const args of [['dance'], ['encode'], ['encode', 'nothing.mp4', '--out', dir], ['check', 'no-such-folder'], ['init', dir], ['init', dir, '--film', dir, '--options', '{oops']]) {
    const { status, stderr } = cli(...args)
    assert.equal(status, 2, args.join(' '))
    assert.ok(stderr.trim() && !/\n\s+at /.test(stderr), stderr)
  }
})

// The small server

test('the server stays in its folder and answers in pieces', async () => {
  const root = join(dir, 'served')
  mkdirSync(root)
  writeFileSync(join(root, 'film.mp4'), '0123456789')
  writeFileSync(join(root, '.env'), 'secret')
  symlinkSync(join(dir, 'outside.html'), join(root, 'link.html'))
  for (const path of ['/../outside.html', '/%2e%2e/outside.html', '/.env', '/link.html', '/none']) assert.equal(resolveFile(root, path), null, path)
  const server = await serve(root)
  try {
    const part = await fetch(`${server.url}film.mp4`, { headers: { range: 'bytes=2-4' } })
    assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234'])
    assert.equal((await fetch(`${server.url}film.mp4`)).status, 200)
  } finally {
    await server.close()
  }
  assert.deepEqual(byteRange('bytes=5-', 10), [5, 9])
  for (const odd of ['bytes=9-2', 'bytes=-5', 'bytes=50-', 'lines=1-2', undefined]) assert.equal(byteRange(odd, 10), null)
})

// The whole way, with a real film of one second

let binary = null
try {
  binary = findFfmpeg()
} catch {}

test('encode: a real film becomes four files that say what they are', { skip: !binary && 'needs ffmpeg (imageio-ffmpeg)' }, async () => {
  const master = join(dir, 'master.mp4')
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc2=size=320x320:rate=24:duration=1', '-f', 'lavfi', '-i', 'sine=duration=1', '-shortest', '-pix_fmt', 'yuv420p', master], { binary })
  const out = join(dir, 'encoded')
  const { status, stdout, stderr } = cli('encode', master, '--out', out, '--safe', '0.3,0.3,0.4,0.4', '--budget', '400k')
  assert.equal(status, 0, stderr)
  assert.match(stdout, /% of the budget/)
  const film = readFilm(out)
  assert.deepEqual([film.shapes.wide.width, film.shapes.wide.height, film.sound], [320, 180, true])
  for (const shape of Object.values(film.shapes)) {
    const [av1, h264] = shape.sources
    assert.match(av1.codec, /^av01\.0\.\d\d[MH]\.08$/)
    assert.match(h264.codec, /^avc1\.64[0-9a-f]{4}$/)
    for (const s of shape.sources) {
      const facts = readMp4(readFileSync(join(out, s.src)))
      assert.ok(facts.faststart && facts.audio && s.bytes <= 400_000)
      assert.ok(Math.abs(facts.seconds - 1) < 0.15)
    }
  }
  const tight = cli('encode', master, '--out', join(dir, 'tight'), '--budget', '10k')
  assert.equal(tight.status, 2)
  assert.match(tight.stderr, /does not fit/)
})

test('dist/ and the example are built from this source', async () => {
  const { buildAll } = await import('../cli/build.mjs')
  for (const [path, text] of Object.entries(await buildAll())) {
    assert.equal(readFileSync(join(ROOT, path), 'utf8'), text, `${path} is old. Run: npm run build`)
    if (path !== 'dist/head.js') assert.equal(readFileSync(join(ROOT, path.replace('dist', 'examples/orrin-quay/site/intro-film')), 'utf8'), text, 'run init on the example again')
  }
})
