// The inline head snippet. It decides before the first paint, puts the poster up, and makes Skip and the page's own
// calls work before the main script has arrived. Built into dist/head.js; the options are filled in by the command line.
import { decide, pickShape } from './rules.js'
import { remember } from './memory.js'
import { askedFor, readSignals } from './signals.js'

const html = document.documentElement
try {
  const options = JSON.parse('__INTRO_FILM_OPTIONS__')
  const decision = decide(readSignals(window, options), options, askedFor(window))
  const later = () => {
    let done
    const promise = new Promise((ok) => (done = ok))
    return { promise, done }
  }
  const still = later()
  const over = later()
  const early = [] // events from before the main script
  const off = new AbortController()

  // `film` is what the page and the main script talk to.
  const film = (window.introFilm = {
    options,
    playing: decision.play,
    reason: decision.reason,
    phase: decision.play ? 'poster' : 'gone',
    still: still.promise, // the picture has stopped moving: the time to start heavy work
    over: over.promise, // the film is gone, or never played
    ready: () => film.send('ready'),
    failed: () => film.send('page-failed'),
    skip: () => film.send('skip'),
    send(type) {
      if (film.phase === 'gone') return
      early.push(type)
      if (type !== 'ready') film.end(type === 'skip' ? 'skipped' : type)
    },
    settle: () => still.done(),
    end(reason) {
      off.abort()
      film.phase = 'gone'
      film.playing = false
      film.reason = reason
      delete html.dataset.film
      for (const name of ['poster', 'ground', 'ratio']) html.style.removeProperty(`--film-${name}`)
      if (!html.getAttribute('style')) html.removeAttribute('style')
      document.querySelector('link[data-film-preload]')?.remove()
      still.done()
      over.done(reason)
    },
    /** The main script takes over: it gets what has happened so far, and all later calls. */
    take(send) {
      off.abort()
      film.send = send
      return early
    },
  })

  if (decision.play) {
    const shape = pickShape(options.shapes, innerWidth, innerHeight)
    const { poster, tiny, width, height } = options.shapes[shape]
    const url = new URL(poster, document.baseURI).href
    film.shape = shape
    html.dataset.film = 'on'
    html.style.setProperty('--film-poster', tiny ? `url("${url}"),url("${tiny}")` : `url("${url}")`)
    html.style.setProperty('--film-ratio', width / height)
    if (options.ground) html.style.setProperty('--film-ground', options.ground)
    const link = document.createElement('link')
    Object.assign(link, { rel: 'preload', as: 'image', href: url, fetchPriority: 'high' })
    link.dataset.filmPreload = ''
    document.head.append(link)

    const { signal } = off
    document.addEventListener('click', (e) => e.target.closest?.('[data-film-skip]') && film.skip(), { signal })
    document.addEventListener('keydown', (e) => e.key === 'Escape' && film.skip(), { signal })
    const begin = () => {
      film.at = performance.now()
      remember(window, options)
      const timer = setTimeout(() => film.end('late-script'), options.scriptMs)
      signal.addEventListener('abort', () => clearTimeout(timer))
    }
    // A page that the browser prepares in advance has not been seen by anyone yet.
    if (document.prerendering) document.addEventListener('prerenderingchange', begin, { once: true })
    else begin()
  } else {
    still.done()
    over.done(decision.reason)
  }
} catch {
  delete html.dataset.film // no film is always a good answer
}
