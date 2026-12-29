// Which part of the master film each shape shows. Pure numbers.

const even = (n) => Math.max(2, Math.round(n / 2) * 2)
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/**
 * The largest rectangle of `ratio` inside the master, moved to hold the safe area.
 * safe: { x, y, w, h } as fractions of the master. focus: [x, y] moves the centre by hand.
 * lost: the share of the safe area (0 to 1) that this shape cannot show.
 */
export function cropFor(master, ratio, { safe = { x: 0.5, y: 0.5, w: 0, h: 0 }, focus = null } = {}) {
  const wide = master.width / master.height > ratio
  const width = Math.min(master.width, even(wide ? master.height * ratio : master.width))
  const height = Math.min(master.height, even(wide ? master.height : master.width / ratio))
  const [cx, cy] = focus || [safe.x + safe.w / 2, safe.y + safe.h / 2]
  const place = (centre, size, whole) => Math.floor(clamp(centre * whole - size / 2, 0, whole - size) / 2) * 2
  const x = place(cx, width, master.width)
  const y = place(cy, height, master.height)
  const overlap = (from, size, start, length) => (length > 0 ? clamp(Math.min(from + size, start + length) - Math.max(from, start), 0, length) / length : 1)
  const seen =
    overlap(x, width, safe.x * master.width, safe.w * master.width) * overlap(y, height, safe.y * master.height, safe.h * master.height)
  return { x, y, width, height, lost: Math.round((1 - seen) * 1000) / 1000 }
}

/** The size of the encoded film: never larger than what the master holds. */
export function outputSize(crop, want) {
  const scale = Math.min(1, want.width / crop.width, want.height / crop.height)
  return { width: even(crop.width * scale), height: even(crop.height * scale) }
}

const numbers = (text, count, what) => {
  const list = String(text).split(',').map(Number)
  if (list.length !== count || list.some((n) => !(n >= 0 && n <= 1))) throw new TypeError(`${what} needs ${count} numbers from 0 to 1, like ${count === 2 ? '0.5,0.4' : '0.25,0.2,0.5,0.6'}`)
  return list
}

export function parseSafe(text) {
  const [x, y, w, h] = numbers(text, 4, '--safe')
  if (x + w > 1.0001 || y + h > 1.0001) throw new TypeError('--safe reaches outside the film: x + width and y + height must stay within 1')
  return { x, y, w, h }
}

export const parseFocus = (text, name) => numbers(text, 2, name)

export function parseSize(text, name) {
  const m = /^(\d{2,4})x(\d{2,4})$/.exec(text)
  if (!m) throw new TypeError(`${name} needs a size like 1920x1080`)
  return { width: even(+m[1]), height: even(+m[2]) }
}

/** "1.5M", "900k" or plain bytes. */
export function parseBytes(text) {
  const m = /^([\d.]+)\s*([km]?)b?$/i.exec(text)
  const bytes = m ? parseFloat(m[1]) * { '': 1, k: 1e3, m: 1e6 }[m[2].toLowerCase()] : NaN
  if (!(bytes >= 10_000)) throw new TypeError('--budget needs a size like 1.5M or 900k')
  return Math.round(bytes)
}
