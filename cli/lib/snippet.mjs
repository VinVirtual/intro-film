// The inline head snippet, its options, and its Content-Security-Policy hash.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { TIMES } from '../../src/machine.js'

const BUILT = new URL('../../dist/head.js', import.meta.url)
const SLOT = /(['"`])__INTRO_FILM_OPTIONS__\1/
const HARD_LIMIT_MS = 20000

export const DEFAULTS = {
  key: 'intro-film', // name in localStorage or sessionStorage
  once: 'visitor', // 'visitor', 'session' or 'always'
  ready: 'load', // 'load': when the page and its fonts have loaded. 'call': when the page calls introFilm.ready()
  handover: 'match', // 'match', 'iris' or 'dissolve'
  slow: ['slow-2g', '2g', '3g'], // connection types that get no film
  scriptMs: 3000, // longest wait for the main script
}
export const TEXTS = {
  name: 'Opening film',
  text: '', // the text alternative: what the film shows
  skip: 'Skip film',
  sound: 'Play sound',
  mute: 'Sound off',
  play: 'Play film',
  wait: 'Nearly there',
}

const fail = (message) => {
  throw new TypeError(message)
}
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v)
const oneOf = (name, list) => (v) => list.includes(v) || fail(`${name} must be ${list.join(', ')}`)
const ms = (name, lo, hi) => (v) => (Number.isFinite(v) && v >= lo && v <= hi) || fail(`${name} must be ${lo} to ${hi} milliseconds`)

const RULES = {
  key: (v) => (typeof v === 'string' && v.length > 0 && v.length <= 100) || fail('key must be 1 to 100 characters'),
  id: (v) => (typeof v === 'string' && /^[\w.-]{1,60}$/.test(v)) || fail('id must be letters, digits, dots and dashes'),
  once: oneOf('once', ['visitor', 'session', 'always']),
  ready: oneOf('ready', ['load', 'call']),
  handover: oneOf('handover', ['match', 'iris', 'dissolve']),
  slow: (v) => Array.isArray(v) || fail('slow must be a list of connection types'),
  scriptMs: ms('scriptMs', 500, 10000),
  times: (v) => {
    if (!isObject(v)) fail('times must be an object')
    for (const [name, value] of Object.entries(v)) {
      if (!Object.hasOwn(TIMES, name)) fail(`Unknown time: ${name} (use ${Object.keys(TIMES).join(', ')})`)
      ms(`times.${name}`, 0, HARD_LIMIT_MS)(value)
    }
  },
}

/** Mistakes must show up here, at build time. In the page the snippet swallows errors and shows no film. */
export function checkOptions(options = {}) {
  if (!isObject(options)) fail('Options must be an object')
  for (const [name, value] of Object.entries(options)) {
    if (Object.hasOwn(TEXTS, name)) typeof value === 'string' || fail(`${name} must be text`)
    else if (Object.hasOwn(RULES, name)) RULES[name](value)
    else fail(`Unknown option: ${name} (use ${[...Object.keys(RULES), ...Object.keys(TEXTS)].join(', ')})`)
  }
  return options
}

/** The hard limit when none is given: the film, plus four seconds for a slow start or a slow page. */
export const limitFor = (seconds) => Math.min(HARD_LIMIT_MS, Math.round(seconds * 1000) + 4000)

/** What the page needs to know, from film.json, the options and the address of the folder. */
export function pageOptions(film, options = {}, { base = '', captions = null } = {}) {
  const o = { ...DEFAULTS, id: film.id, ...checkOptions(options) }
  RULES.id(o.id)
  const times = { maxMs: limitFor(film.seconds), ...o.times }
  if (times.maxMs < film.seconds * 1000) fail(`times.maxMs (${times.maxMs}) is shorter than the film (${film.seconds} s)`)
  const shapes = {}
  for (const [name, s] of Object.entries(film.shapes)) {
    const sources = s.sources.map(({ src, type, codec, bitrate, fps }) => ({ src: base + src, type, codec, bitrate, fps }))
    shapes[name] = { width: s.width, height: s.height, poster: base + s.poster, tiny: s.tiny, sources }
  }
  return {
    id: o.id, key: o.key, once: o.once, slow: o.slow, ready: o.ready, handover: o.handover, scriptMs: o.scriptMs, times,
    sound: film.sound, ground: film.ground, captions: captions && base + captions,
    labels: { sound: o.sound || TEXTS.sound, mute: o.mute || TEXTS.mute },
    shapes,
  }
}

export function makeSnippet(options, source = readFileSync(BUILT, 'utf8')) {
  if (!SLOT.test(source)) throw new Error('dist/head.js has no options slot. Run: npm run build')
  // The text sits in a JS string inside a <script> tag, so no "<" and no line separators may survive.
  const text = JSON.stringify(JSON.stringify(options)).replace(/[<\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
  return source.trim().replace(SLOT, () => text)
}

export const cspHash = (code) => `'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`

/** The inline scripts of a page that carry our snippet, with their hashes. */
export function findSnippets(html) {
  const bare = html.replace(/<!--[\s\S]*?-->/g, '')
  return [...bare.matchAll(/<script>([\s\S]*?)<\/script>/gi)].filter((m) => m[1].includes('introFilm')).map((m) => ({ code: m[1], hash: cspHash(m[1]) }))
}
