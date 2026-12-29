// startIntroFilm: takes over from the head snippet and runs the film. See references/api.md for the page's side.
import { playable } from './codec.js'
import { handOver } from './handover.js'
import { createMachine } from './machine.js'

const WHEEL_SKIPS = 60 // pixels of scrolling that mean "let me in"
const TOUCH_SKIPS = 40
const SCROLL_KEYS = ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']

export function startIntroFilm(win = globalThis.window) {
  const doc = win.document
  const film = win.introFilm
  const layer = doc.querySelector('[data-film]:not(html)')
  if (!film?.playing || !layer) {
    layer?.remove()
    if (film?.playing) film.end('no-markup')
    return
  }
  // Prepared in advance by the browser: wait until somebody looks.
  if (doc.prerendering) doc.addEventListener('prerenderingchange', () => run(win, doc, film, layer), { once: true })
  else run(win, doc, film, layer)
}

function run(win, doc, film, layer) {
  const { options, shape: shapeName } = film
  const shape = options.shapes[shapeName]
  const part = (name) => layer.querySelector(`[data-film-${name}]`)
  const stage = part('stage')
  const buttons = { skip: part('skip'), sound: part('sound'), play: part('play') }
  const now = () => win.performance.now()
  const off = new win.AbortController()
  const { signal } = off
  const on = (target, type, fn, more) => target?.addEventListener(type, fn, { signal, ...more })
  const machine = createMachine(options.times, film.at ?? now())
  const labels = options.labels

  let timer
  let phase = 'poster'
  let sources = []

  const video = doc.createElement('video')
  Object.assign(video, { muted: true, playsInline: true, preload: 'auto', disablePictureInPicture: true, disableRemotePlayback: true })
  for (const name of ['muted', 'playsinline']) video.setAttribute(name, '') // some phones look at the attributes only
  video.setAttribute('aria-hidden', 'true') // the text alternative next to it is what a screen reader gets
  video.tabIndex = -1

  /** Every event goes through here: feed the machine, act on a new phase, set the next alarm. */
  function send(type) {
    if (phase === 'gone') return
    machine.send(type, now())
    act()
  }

  function act() {
    const { state } = machine
    if (state.phase !== phase) {
      phase = film.phase = state.phase
      enter[phase]?.(state)
      if (phase !== 'gone') tell(state)
    }
    win.clearTimeout(timer)
    const wait = machine.wait(now())
    if (phase !== 'gone' && wait < Infinity) timer = win.setTimeout(alarm, Math.ceil(wait))
  }

  const tell = ({ phase: name, reason }) => doc.dispatchEvent(new win.CustomEvent('film:phase', { detail: { phase: name, reason } }))

  const enter = {
    playing() {
      show(buttons.play, false)
      show(buttons.sound, !!options.sound)
    },
    offer() {
      show(buttons.play, true)
    },
    holding() {
      video.pause()
      show(buttons.play, false)
      show(buttons.sound, false)
      film.settle()
      layer.dataset.filmHolding = '' // the stylesheet shows the "nearly there" line after a moment
    },
    handover({ kind, reason }) {
      film.settle()
      film.reason = reason
      const quick = kind === 'quick'
      const duration = quick ? machine.times.quickMs : machine.times.handoverMs
      const style = kind === 'match' ? options.handover : 'dissolve'
      if (reason !== 'ended') video.pause()
      freeFocus()
      doc.documentElement.dataset.film = 'leaving' // the page is free from here: clicks, keys and scrolling go to it
      // Once it is smaller than the window, Chrome would report the poster behind the film as a new largest paint.
      if (reason === 'ended') stage.style.backgroundImage = 'none'
      film.handover = handOver({ win, stage, shape, style, duration })
      fadeSound(duration)
    },
    gone: remove,
  }

  function show(button, visible) {
    if (!button || button.hidden === !visible) return
    if (!visible && doc.activeElement === button) buttons.skip?.focus({ preventScroll: true })
    button.hidden = !visible
  }

  /** If the focus is on one of our buttons it moves to the start of the page. Otherwise it is left alone. */
  function freeFocus() {
    if (!layer.contains(doc.activeElement)) return
    const target = doc.querySelector('[data-film-focus]') || doc.querySelector('main') || doc.querySelector('h1')
    if (!target) return
    const had = target.hasAttribute('tabindex')
    if (!had) {
      target.tabIndex = -1
      target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true })
    }
    target.focus({ preventScroll: true, focusVisible: false })
  }

  function fadeSound(duration) {
    if (video.muted) return
    const steps = 10
    for (let i = 1; i <= steps; i++) win.setTimeout(() => (video.volume = 1 - i / steps), (duration * i) / steps)
  }

  function remove({ reason }) {
    freeFocus()
    off.abort()
    win.clearTimeout(timer)
    video.pause()
    video.replaceChildren()
    video.removeAttribute('src')
    video.load() // drops the download and the decoder
    layer.remove()
    film.end(reason)
    doc.dispatchEvent(new win.CustomEvent('film:phase', { detail: { phase: 'gone', reason } }))
  }

  // Playing

  function play() {
    const started = video.play()
    started?.catch((error) => {
      if (error.name === 'NotAllowedError') send('refused')
      else if (error.name === 'NotSupportedError') next()
      // AbortError: we paused or changed the file ourselves
    })
  }

  let loaded = null
  function next() {
    const source = sources.shift()
    if (!source) return send('broken')
    loaded = source
    film.source = source.src
    video.src = source.src
    if (!doc.hidden) play()
  }

  function onError() {
    // The first file may be broken or missing. In the middle of the film a second start would be worse than leaving.
    if (loaded && phase === 'poster') next()
    else send('broken')
  }

  let last = -1
  const moved = () => {
    const did = video.currentTime > last && video.currentTime > 0
    last = Math.max(last, video.currentTime)
    return did
  }
  const onProgress = () => moved() && send('progress')
  // On a busy page the video's own events come late, so look at the film itself before calling it frozen.
  const alarm = () => send(moved() ? 'progress' : 'tick')

  async function start() {
    addCaptions()
    stage.append(video)
    try {
      sources = await playable(win, video, shape)
    } catch (error) {
      console.warn('intro-film:', error)
    }
    if (phase === 'poster') next()
  }

  function addCaptions() {
    const line = part('caption')
    if (!options.captions || !line) return
    const track = doc.createElement('track')
    Object.assign(track, { kind: 'captions', src: options.captions, default: true })
    video.append(track)
    if (!track.track) return
    track.track.mode = 'hidden' // the browser reads the file, we place the words: its own box may be off screen
    on(track.track, 'cuechange', () => {
      line.textContent = [...(track.track.activeCues || [])].map((cue) => cue.getCueAsHTML().textContent).join('\n')
    })
  }

  on(video, 'error', onError)
  on(video, 'timeupdate', onProgress)
  on(video, 'playing', onProgress)
  on(video, 'ended', () => send('ended'))

  // The visitor

  on(buttons.skip, 'click', () => send('skip'))
  on(buttons.play, 'click', () => {
    send('pressed')
    play()
  })
  on(buttons.sound, 'click', () => {
    video.muted = !video.muted
    setSoundLabel()
    if (video.paused && phase === 'playing') play() // some browsers pause a film when its sound comes on
  })
  function setSoundLabel() {
    if (buttons.sound) buttons.sound.textContent = video.muted ? labels.sound : labels.mute
  }

  on(win, 'keydown', (event) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
    const onButton = event.key === ' ' && event.target.closest?.('button')
    if (event.key === 'Escape' || (SCROLL_KEYS.includes(event.key) && !onButton)) {
      if (phase === 'handover') return // already leaving: the key belongs to the page
      event.preventDefault()
      send('skip')
    }
  })

  // Scrolling means "let me in". The page stays at its top: the first scroll opens it, the next one moves it.
  let wheeled = 0
  on(layer, 'wheel', (event) => {
    event.preventDefault()
    wheeled += Math.abs(event.deltaY)
    if (wheeled > WHEEL_SKIPS) send('skip')
  }, { passive: false })
  let touchedAt = null
  on(layer, 'touchstart', (event) => (touchedAt = event.touches[0].clientY), { passive: true })
  on(layer, 'touchmove', (event) => {
    if (event.touches.length > 1) return // pinch to zoom stays possible
    event.preventDefault()
    if (touchedAt !== null && Math.abs(event.touches[0].clientY - touchedAt) > TOUCH_SKIPS) send('skip')
  }, { passive: false })

  // The page is not locked. If the focus moves into it, by Tab or by a screen reader, the film must not cover it.
  on(doc, 'focusin', (event) => {
    if (!layer.contains(event.target)) send('skip')
  })

  on(doc, 'visibilitychange', () => {
    if (doc.hidden) {
      machine.hide(now())
      video.pause()
    } else {
      machine.show(now())
      if (video.src && ['poster', 'playing'].includes(phase)) play()
    }
    act()
  })
  on(win.matchMedia?.('(prefers-reduced-motion: reduce)'), 'change', (event) => event.matches && send('skip'))
  on(win, 'pagehide', () => send('left')) // so that Back does not bring a half-played film

  // The page

  if (options.ready === 'load') {
    const loadedPage = async () => {
      await doc.fonts?.ready
      film.ready()
    }
    if (doc.readyState === 'complete') loadedPage()
    else on(win, 'load', loadedPage)
  } else {
    // The page calls introFilm.ready() itself. If its own code breaks first, that call may never come.
    on(win, 'error', (event) => {
      const el = event.target
      const own = el === win ? !!event.error : el.localName === 'script' && new URL(el.src, doc.baseURI).origin === win.location.origin
      if (own && !machine.state.ready) send('page-failed')
    }, { capture: true })
  }

  setSoundLabel()
  const early = film.take(send)
  if (doc.hidden) machine.hide(now())
  for (const type of early) send(type)
  act()
  if (phase !== 'gone') start()
}
