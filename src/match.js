// Geometry for the matched frame: move the film's picture exactly onto the same picture in the page. Pure numbers.

/** Where a picture of size `natural` is drawn inside `box` with object-fit: cover. */
export function coverRect(box, natural, position = [0.5, 0.5]) {
  const scale = Math.max(box.width / natural.width, box.height / natural.height)
  const width = natural.width * scale
  const height = natural.height * scale
  return { x: box.x + (box.width - width) * position[0], y: box.y + (box.height - height) * position[1], width, height }
}

/** "50% 30%" -> [0.5, 0.3]. Lengths in px are rare here and count as the middle. */
export function parsePosition(text = '') {
  const parts = text.trim().split(/\s+/)
  return [0, 1].map((i) => (/^-?[\d.]+%$/.test(parts[i] || '') ? parseFloat(parts[i]) / 100 : 0.5))
}

/**
 * from: the film's picture on screen. to: the page's picture as drawn. box: the part of it that the page shows.
 * Gives a transform (origin top left) and an inset in the film's own pixels, so both edges and content line up.
 */
export function matchFrames(from, to, box) {
  const scale = to.width / from.width
  const inset = [
    (box.y - to.y) / scale,
    (to.x + to.width - box.x - box.width) / scale,
    (to.y + to.height - box.y - box.height) / scale,
    (box.x - to.x) / scale,
  ].map((v) => Math.max(0, v))
  return { x: to.x - from.x, y: to.y - from.y, scale, inset }
}

/** The part of the film's picture that the window shows at the start, as an inset. */
export function windowInset(from, view) {
  return [-from.y, from.x + from.width - view.width, from.y + from.height - view.height, -from.x].map((v) => Math.max(0, v))
}

/** Radius of a circle at (x, y) that covers the whole window. */
export const irisRadius = (x, y, view) => Math.hypot(Math.max(x, view.width - x), Math.max(y, view.height - y))
