// Runs inside the page before any of its scripts. Makes this Chrome behave like another one, and keeps a record.
// Everything here is a simulation and the report says so.

export function simulate({ connection, noAv1, refuse, hang, noStorage, neverReady, patience = 1 }) {
  const log = (window.__check = { frames: [], shifts: 0, paints: [], blocked: [], errors: [], left: null })

  if (connection && window.NetworkInformation) {
    Object.defineProperty(NetworkInformation.prototype, 'effectiveType', { configurable: true, get: () => connection })
  }
  if (noAv1) {
    const can = HTMLMediaElement.prototype.canPlayType
    HTMLMediaElement.prototype.canPlayType = function (type) {
      return /av01/.test(type) ? '' : can.call(this, type)
    }
  }
  if (refuse) {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      return navigator.userActivation?.hasBeenActive ? play.call(this) : Promise.reject(new DOMException('Autoplay refused (simulated)', 'NotAllowedError'))
    }
  }
  if (noStorage) {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, { configurable: true, get: () => { throw new DOMException('Storage refused (simulated)', 'SecurityError') } })
    }
  }
  if (neverReady || patience > 1) {
    let film
    Object.defineProperty(window, 'introFilm', {
      configurable: true,
      get: () => film,
      set(value) {
        film = value
        if (neverReady) film.ready = () => {} // the page's own "I am ready" never arrives
        // A slow test machine: more time for the clocks that wait for the machine. The handover keeps its own.
        const { options } = film
        options.scriptMs *= patience
        const { startMs = 3000, stallMs = 1500, maxMs } = options.times
        Object.assign(options.times, { startMs: startMs * patience, stallMs: stallMs * patience, maxMs: maxMs * patience })
      },
    })
  }

  document.addEventListener('securitypolicyviolation', (e) => log.blocked.push(`${e.effectiveDirective} ${e.blockedURI}`))
  document.addEventListener('film:phase', (e) => {
    if (e.detail.phase === 'gone') log.left = { reason: e.detail.reason, at: performance.now() }
    log.last = e.detail
  })
  const name = (el) => (el ? el.localName + (el.id ? `#${el.id}` : '') : 'an element that is gone')
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) log.paints.push({ what: name(e.element), inFilm: !!e.element?.closest?.('[data-film]:not(html)'), at: Math.round(e.startTime), text: e.url ? '' : e.element?.textContent.trim().slice(0, 40) })
  }).observe({ type: 'largest-contentful-paint', buffered: true })
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) log.shifts += e.value
  }).observe({ type: 'layout-shift', buffered: true })

  // One line for every change of what covers the page.
  const sample = () => {
    if (document.body) {
      const layer = document.querySelector('[data-film]:not(html)')
      const now = { covered: !!layer?.checkVisibility() && document.documentElement.dataset.film === 'on', phase: window.introFilm?.phase }
      const last = log.frames.at(-1)
      if (!last || last.covered !== now.covered || last.phase !== now.phase) log.frames.push({ ...now, at: Math.round(performance.now()) })
    }
    requestAnimationFrame(sample)
  }
  requestAnimationFrame(sample)
}
