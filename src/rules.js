// Pure rules: should the film play, in which shape, from which file. No browser objects in here, so node can test it.

/** Reasons not to play, in the order they are looked at. The first that holds is the reason given. */
export const REASONS = /* @__PURE__ */ Object.freeze([
  'reduced-motion', // the visitor asked for less motion. Nothing overrules this
  'save-data', // the visitor asked for less data. Nothing overrules this
  'no-storage', // the visit cannot be remembered, so the film would play on every page load
  'slow-connection',
  'deep-link', // the address names a section: they came for that, not for a film
  'came-back', // Back or Forward
  'seen',
])

const CANNOT_BE_ASKED_FOR = 2 // the first two reasons beat ?film=play too

/**
 * signals: { reducedMotion, saveData, connection, hash, navigation, storage, seen }
 * options: { once, slow }
 * asked: true when the address says ?film=play
 */
export function decide(signals, options = {}, asked = false) {
  const { once = 'visitor', slow = ['slow-2g', '2g', '3g'] } = options
  const holds = {
    'reduced-motion': !!signals.reducedMotion,
    'save-data': !!signals.saveData,
    'no-storage': once !== 'always' && !signals.storage,
    'slow-connection': slow.includes(signals.connection),
    'deep-link': !!signals.hash,
    'came-back': signals.navigation === 'back_forward',
    seen: once !== 'always' && !!signals.seen,
  }
  const list = asked ? REASONS.slice(0, CANNOT_BE_ASKED_FOR) : REASONS
  const reason = list.find((name) => holds[name])
  return reason ? { play: false, reason } : { play: true, reason: asked ? 'asked' : 'first-visit' }
}

/** The shape that loses least to cropping in this window. shapes: { wide: { width, height }, tall: { ... } } */
export function pickShape(shapes, width, height) {
  const names = Object.keys(shapes)
  if (!(width > 0 && height > 0)) return names[0]
  const loss = (name) => Math.abs(Math.log(shapes[name].width / shapes[name].height / (width / height)))
  return names.reduce((best, name) => (loss(name) < loss(best) ? name : best))
}

/**
 * Which files to try, best first. `able` says what this browser reported for each source:
 * { supported, smooth }. A file it can decode but not smoothly goes last instead of being dropped.
 */
export function orderSources(sources, able) {
  const usable = sources.map((source, i) => ({ source, ...able[i] })).filter((s) => s.supported)
  return [...usable.filter((s) => s.smooth), ...usable.filter((s) => !s.smooth)].map((s) => s.source)
}
