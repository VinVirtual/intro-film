import assert from 'node:assert/strict'
import test from 'node:test'
import { start } from './helpers.mjs'

const CALL = { options: { ready: 'call' } }
const ready = async (f) => {
  f.film.ready()
  await f.clock.pass(0)
}

test('plays muted and inline, from the best file, out of reach of screen readers', async () => {
  const f = await start()
  assert.equal(f.video.src, 'https://quay.example/intro-film/wide-av1.mp4')
  assert.equal(f.video.muted, true)
  assert.ok(f.video.hasAttribute('muted') && f.video.hasAttribute('playsinline'))
  assert.equal(f.video.getAttribute('aria-hidden'), 'true')
  assert.equal(f.video.wantsToPlay, true)
  assert.match(f.layer.querySelector('[data-film-text]').textContent, /What it shows/)
})

test('without AV1 it asks for H.264', async () => {
  const f = await start({ before: (win) => (win.HTMLMediaElement.prototype.canPlayType = (type) => (/av01/.test(type) ? '' : 'probably')) })
  assert.match(f.video.src, /wide-h264/)
})

test('AV1 that would stutter comes after H.264', async () => {
  const decodingInfo = async ({ video }) => ({ supported: true, smooth: !/av01/.test(video.contentType) })
  const f = await start({ before: (win) => Object.defineProperty(win.navigator, 'mediaCapabilities', { value: { decodingInfo } }) })
  assert.match(f.video.src, /wide-h264/)
})

test('no answer about smoothness: H.264, which has a chip nearly everywhere', async () => {
  const f = await start({ before: (win) => Object.defineProperty(win.navigator, 'mediaCapabilities', { value: undefined }) })
  assert.match(f.video.src, /wide-h264/)
})

test('a browser that never answers the question is not waited for', async () => {
  const decodingInfo = () => new Promise(() => {})
  const f = await start({ before: (win) => Object.defineProperty(win.navigator, 'mediaCapabilities', { value: { decodingInfo } }) })
  await f.clock.pass(400)
  assert.match(f.video.src, /wide-h264/)
})

test('a broken first file: the second is tried, then the page', async () => {
  const f = await start()
  await f.fire(f.video, 'error')
  assert.match(f.video.src, /wide-h264/)
  await ready(f)
  await f.fire(f.video, 'error')
  assert.equal(f.film.phase, 'handover')
  await f.clock.pass(900)
  assert.equal(f.film.reason, 'film-failed')
})

test('to the end: everything is taken away and the video lets go of its file', async () => {
  const f = await start(CALL)
  await f.playTo(1)
  await ready(f)
  await f.fire(f.video, 'ended')
  assert.equal(f.html.dataset.film, 'leaving')
  await f.clock.pass(900)
  assert.equal(f.phase(), 'gone')
  assert.equal(f.layer.isConnected, false)
  assert.equal(f.html.dataset.film, undefined)
  assert.equal(f.html.hasAttribute('style'), false)
  assert.equal(f.video.hasAttribute('src'), false)
  assert.equal(f.video.loads, 1)
  assert.deepEqual(f.phases.map((p) => p.phase), ['playing', 'handover', 'gone'])
  assert.equal(await f.film.over, 'ended')
})

test('page late: rests on the last frame, tells the page that it is still, waits', async () => {
  const f = await start(CALL)
  let still = false
  f.film.still.then(() => (still = true))
  await f.playTo(1)
  assert.equal(still, false)
  await f.fire(f.video, 'ended')
  assert.equal(f.phase(), 'holding')
  assert.equal(still, true)
  assert.ok('filmHolding' in f.layer.dataset)
  await f.clock.pass(2000)
  assert.equal(f.phase(), 'holding')
  await ready(f)
  assert.equal(f.phase(), 'handover')
})

test('ready: load waits for the load event', async () => {
  const f = await start({ before: (win) => Object.defineProperty(win.document, 'readyState', { get: () => 'interactive' }) })
  await f.playTo(1)
  await f.fire(f.video, 'ended')
  assert.equal(f.phase(), 'holding')
  await f.fire(f.win, 'load')
  assert.equal(f.phase(), 'handover')
})

test('ready: call. If the page\'s own code breaks first, the film leaves', async () => {
  const f = await start(CALL)
  f.win.dispatchEvent(new f.win.ErrorEvent('error', { error: new Error('scene broke') }))
  assert.equal(f.film.reason, 'page-failed')
  assert.equal(f.layer.isConnected, false)
})

test('a blocked script of somebody else is not a failed page', async () => {
  const f = await start(CALL)
  const script = f.doc.createElement('script')
  script.src = 'https://numbers.example/count.js'
  script.type = 'text/plain'
  f.doc.body.append(script)
  await f.fire(script, 'error')
  assert.equal(f.phase(), 'poster')
})

test('autoplay refused: Play shows, a press starts the film', async () => {
  let allowed = false
  const f = await start({
    before: (win) => (win.HTMLMediaElement.prototype.play = async () => {
      if (!allowed) throw Object.assign(new Error('no'), { name: 'NotAllowedError' })
    }),
  })
  assert.equal(f.phase(), 'offer')
  assert.equal(f.button('play').hidden, false)
  allowed = true
  f.button('play').focus()
  f.button('play').click()
  await f.playTo(0.2)
  assert.equal(f.phase(), 'playing')
  assert.equal(f.button('play').hidden, true)
  assert.equal(f.doc.activeElement, f.button('skip'), 'the focus must not fall off a button that disappears')
})

test('sound: off, on, off, and the button says what it does', async () => {
  const f = await start()
  assert.equal(f.button('sound').hidden, true)
  await f.playTo(0.1)
  assert.equal(f.button('sound').hidden, false)
  assert.equal(f.button('sound').textContent, 'Play sound')
  f.button('sound').click()
  assert.deepEqual([f.video.muted, f.button('sound').textContent], [false, 'Sound off'])
  f.button('sound').click()
  assert.equal(f.video.muted, true)
})

test('a film without sound shows no sound button', async () => {
  const { FILM } = await import('./helpers.mjs')
  const f = await start({ film: { ...FILM, sound: false } })
  await f.playTo(0.1)
  assert.equal(f.button('sound').hidden, true)
})

test('Skip with the keyboard: the focus goes to the start of the page and leaves no tabindex', async () => {
  const f = await start()
  f.button('skip').focus()
  f.button('skip').click()
  const main = f.doc.querySelector('main')
  assert.equal(f.doc.activeElement, main)
  await f.clock.pass(200)
  assert.equal(f.phase(), 'gone')
  main.blur()
  assert.equal(main.hasAttribute('tabindex'), false)
})

test('a visitor who never touched the film keeps the focus where it was', async () => {
  const f = await start(CALL)
  await f.playTo(1)
  await ready(f)
  await f.fire(f.video, 'ended')
  assert.equal(f.doc.activeElement, f.doc.body)
})

test('focus moving into the page opens it', async () => {
  const f = await start()
  f.doc.getElementById('link').focus()
  assert.equal(f.film.phase, 'handover')
  assert.equal(f.doc.activeElement.id, 'link')
})

test('scrolling opens the page, a small nudge does not', async () => {
  const f = await start()
  const nudge = await f.fire(f.layer, 'wheel', { deltaY: 20 })
  assert.equal(nudge.defaultPrevented, true)
  assert.equal(f.phase(), 'poster')
  await f.fire(f.layer, 'wheel', { deltaY: 80 })
  assert.equal(f.phase(), 'handover')
})

test('a swipe opens the page, a pinch does not', async () => {
  const f = await start()
  await f.fire(f.layer, 'touchstart', { touches: [{ clientY: 500 }] })
  const pinch = await f.fire(f.layer, 'touchmove', { touches: [{ clientY: 300 }, { clientY: 700 }] })
  assert.equal(pinch.defaultPrevented, false)
  assert.equal(f.phase(), 'poster')
  await f.fire(f.layer, 'touchmove', { touches: [{ clientY: 440 }] })
  assert.equal(f.phase(), 'handover')
})

test('scroll keys open the page, but Space on a button presses the button', async () => {
  const f = await start()
  await f.fire(f.button('sound'), 'keydown', { key: ' ' })
  assert.equal(f.phase(), 'poster')
  await f.fire(f.doc.body, 'keydown', { key: 'PageDown', ctrlKey: true })
  assert.equal(f.phase(), 'poster')
  await f.fire(f.doc.body, 'keydown', { key: 'PageDown' })
  assert.equal(f.phase(), 'handover')
})

test('a hidden tab pauses, and plays on when it is back', async () => {
  const f = await start()
  await f.playTo(1)
  const look = (hidden) => {
    Object.defineProperty(f.doc, 'hidden', { configurable: true, get: () => hidden })
    f.doc.dispatchEvent(new f.win.Event('visibilitychange'))
  }
  look(true)
  assert.equal(f.video.wantsToPlay, false)
  await f.clock.pass(60000)
  assert.equal(f.phase(), 'playing')
  look(false)
  assert.equal(f.video.wantsToPlay, true)
})

test('leaving the page ends the film, so Back does not bring half of one', async () => {
  const f = await start()
  await f.fire(f.win, 'pagehide')
  assert.equal(f.film.reason, 'left')
  assert.equal(f.layer.isConnected, false)
})

test('a visitor without a film: the markup goes, no video is made', async () => {
  const f = await start({ url: 'https://quay.example/#visit' })
  assert.equal(f.layer, null)
  assert.equal(f.doc.querySelector('video'), null)
})

test('captions go into our own line as plain text', async () => {
  const f = await start({ captions: 'captions.vtt' })
  assert.equal(f.video.querySelector('track')?.getAttribute('src'), 'intro-film/captions.vtt')
})
