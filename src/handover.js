// The three ways to leave: matched frame, iris, dissolve. Web Animations only, so no inline styles are left behind.
import { coverRect, irisRadius, matchFrames, parsePosition, windowInset } from './match.js'

const EASE = 'cubic-bezier(.65,0,.15,1)'
const px = (list) => list.map((v) => `${v.toFixed(2)}px`).join(' ')
const middle = (r) => [r.x + r.width / 2, r.y + r.height / 2]

const onScreen = (r, view) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < view.height && r.left < view.width

/** The page's own copy of the last frame: [data-film-match], or the first picture inside it. */
function findTarget(doc) {
  for (const el of doc.querySelectorAll('[data-film-match]')) {
    const picture = el.matches('img,video,canvas') ? el : el.querySelector('img,video,canvas') || el
    const rect = picture.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return { picture, rect }
  }
  return null
}

function matched(win, stage, shape, target, duration) {
  const from = stage.getBoundingClientRect()
  const view = { width: win.innerWidth, height: win.innerHeight }
  const position = parsePosition(win.getComputedStyle(target.picture).objectPosition)
  const to = coverRect(target.rect, shape, position)
  const move = matchFrames(from, to, target.rect)
  const start = { transform: 'translate(0px, 0px) scale(1)', clipPath: `inset(${px(windowInset(from, view))})`, transformOrigin: '0 0' }
  const end = { transform: `translate(${px([move.x])}, ${px([move.y])}) scale(${move.scale})`, clipPath: `inset(${px(move.inset)})`, transformOrigin: '0 0' }
  return [
    { ...start, opacity: 1, easing: EASE },
    { ...end, opacity: 1, offset: 0.78, easing: 'ease-out' },
    { ...end, opacity: 0 },
  ]
}

function iris(win, stage, target) {
  const view = { width: win.innerWidth, height: win.innerHeight }
  const from = stage.getBoundingClientRect()
  const [x, y] = target ? middle(target.rect) : [view.width / 2, view.height / 2]
  const at = `at ${px([x - from.x])} ${px([y - from.y])}`
  return [
    { clipPath: `circle(${irisRadius(x, y, view).toFixed(1)}px ${at})`, easing: EASE },
    { clipPath: `circle(0px ${at})` },
  ]
}

const dissolve = () => [{ opacity: 1 }, { opacity: 0 }]

/** Starts the animation. Which one ran is returned, because a match needs something to match. */
export function handOver({ win, stage, shape, style, duration }) {
  const view = { width: win.innerWidth, height: win.innerHeight }
  const found = style === 'dissolve' ? null : findTarget(win.document)
  const target = found && onScreen(found.rect, view) ? found : null
  const used = style === 'match' && !target ? 'dissolve' : style
  const frames = { match: () => matched(win, stage, shape, target, duration), iris: () => iris(win, stage, target), dissolve }[used]()
  stage.animate?.(frames, { duration, fill: 'forwards', easing: used === 'dissolve' ? 'ease-out' : 'linear' })
  return used
}
