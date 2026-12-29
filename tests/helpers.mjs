// A page with the film in it, in jsdom, with a clock and a video that the test drives.
import { JSDOM } from 'jsdom'
import { bodyBlock } from '../cli/lib/page.mjs'
import { makeSnippet, pageOptions } from '../cli/lib/snippet.mjs'
import { startIntroFilm } from '../src/film.js'

const source = (src, codec) => ({ src, type: 'video/mp4', codec, bytes: 900000, bitrate: 1200000, fps: 30 })
export const FILM = {
  id: 'abc123', seconds: 6, sound: true, ground: '#112233', budget: 1500000,
  shapes: {
    wide: { width: 1920, height: 1080, poster: 'wide-first.webp', last: 'wide-last.webp', tiny: 'data:image/webp;base64,AAAA', sources: [source('wide-av1.mp4', 'av01.0.08M.08'), source('wide-h264.mp4', 'avc1.640028')] },
    tall: { width: 1080, height: 1920, poster: 'tall-first.webp', last: 'tall-last.webp', tiny: 'data:image/webp;base64,BBBB', sources: [source('tall-av1.mp4', 'av01.0.08M.08'), source('tall-h264.mp4', 'avc1.640028')] },
  },
}

export function openPage({ options = {}, captions = null, url = 'https://quay.example/', size = [1280, 800], before = () => {}, body = '<main><h1>Quay</h1><a href="#x" id="link">x</a></main>', film = FILM } = {}) {
  const code = makeSnippet(pageOptions(film, options, { base: 'intro-film/', captions }))
  const markup = bodyBlock({ text: 'What it shows' }, 'intro-film/').replace(/<script[\s\S]*?<\/script>/, '')
  const errors = []
  const dom = new JSDOM(`<!doctype html><html><head><script>${code}</script></head><body>${markup}${body}</body></html>`, {
    url, runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(win) {
      Object.assign(win, { innerWidth: size[0], innerHeight: size[1] })
      win.addEventListener('error', (e) => errors.push(e.message))
      const plain = win.HTMLMediaElement.prototype
      plain.canPlayType = () => 'probably'
      plain.play = function () { this.wantsToPlay = true; return Promise.resolve() }
      plain.pause = function () { this.wantsToPlay = false }
      plain.load = function () { this.loads = (this.loads || 0) + 1 }
      const mediaCapabilities = { decodingInfo: async () => ({ supported: true, smooth: true }) }
      Object.defineProperty(win.navigator, 'mediaCapabilities', { configurable: true, value: mediaCapabilities })
      before(win)
    },
  })
  return { win: dom.window, doc: dom.window.document, html: dom.window.document.documentElement, film: dom.window.introFilm, errors }
}

/** Replaces the window's timers with ones that only move when told to. */
function fakeClock(win) {
  let now = win.introFilm.at ?? 0
  let next = 1
  const timers = new Map()
  win.performance.now = () => now
  win.setTimeout = (fn, ms = 0, ...args) => {
    timers.set(next, { at: now + ms, fn: () => fn(...args) })
    return next++
  }
  win.clearTimeout = (id) => timers.delete(id)
  return {
    async pass(ms) {
      const end = now + ms
      for (;;) {
        await settle()
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        now = Math.max(now, due[1].at)
        due[1].fn()
      }
      now = end
      await settle()
    },
  }
}
const settle = async () => {
  for (let i = 0; i < 12; i++) await null
}

/** Opens the page, starts the film, and gives the test its hands on it. */
export async function start(setup = {}) {
  const page = openPage(setup)
  const { win, doc, film } = page
  const clock = fakeClock(win)
  const phases = []
  doc.addEventListener('film:phase', (e) => phases.push(e.detail))
  startIntroFilm(win)
  await clock.pass(0)
  const layer = doc.querySelector('[data-film]:not(html)')
  const video = layer?.querySelector('video')
  return {
    ...page, clock, phases, layer, video,
    button: (name) => layer.querySelector(`[data-film-${name}]`),
    /** The film moves on to this second. */
    async playTo(seconds) {
      Object.defineProperty(video, 'currentTime', { configurable: true, value: seconds })
      video.dispatchEvent(new win.Event('timeupdate'))
      await clock.pass(0)
    },
    async fire(target, type, more = {}) {
      const event = Object.assign(new win.Event(type, { bubbles: true, cancelable: true }), more)
      target.dispatchEvent(event)
      await clock.pass(0)
      return event
    },
    phase: () => film.phase,
  }
}
