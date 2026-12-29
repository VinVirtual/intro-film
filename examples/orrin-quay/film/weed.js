// Draws the seaweed: feathery red algae, grown by branching. White on black: brighter means less light gets through.

/** A small repeatable random generator, so every render gives the same plant. */
export function randomFrom(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function strand(ctx, x, y, angle, length, width, bend, density) {
  const steps = Math.max(6, Math.round(length / 7))
  const points = []
  for (let i = 0; i <= steps; i++) {
    points.push([x, y, angle])
    x += (Math.cos(angle) * length) / steps
    y += (Math.sin(angle) * length) / steps
    angle += bend / steps
  }
  // One tapered outline, so a strand has no visible joints.
  const side = (sign) => points.map(([px, py, a], i) => {
    const w = (width * (1 - (0.82 * i) / steps)) / 2
    return [px + Math.cos(a + (sign * Math.PI) / 2) * w, py + Math.sin(a + (sign * Math.PI) / 2) * w]
  })
  ctx.fillStyle = `rgb(255 255 255 / ${density})`
  ctx.beginPath()
  for (const [px, py] of [...side(1), ...side(-1).reverse()]) ctx.lineTo(px, py)
  ctx.closePath()
  ctx.fill()
  return points
}

function grow(ctx, rnd, plant, x, y, angle, length, width, depth, turn) {
  const bend = turn * (0.25 + rnd() * 0.5)
  const points = strand(ctx, x, y, angle, length, width, bend, 0.5 + 0.12 * depth)
  if (depth === 0) return
  const pairs = Math.round(plant.pairs[depth - 1] * (0.85 + rnd() * 0.3))
  for (let i = 1; i <= pairs; i++) {
    const at = 0.1 + (0.9 * i) / (pairs + 0.4)
    const [px, py, a] = points[Math.min(points.length - 1, Math.round(at * (points.length - 1)))]
    const sign = i % 2 ? 1 : -1
    const shape = Math.sin(Math.PI * (0.18 + 0.74 * at)) // short at both ends, long in the middle
    const size = length * plant.reach[depth - 1] * shape * (0.75 + rnd() * 0.5)
    grow(ctx, rnd, plant, px, py, a + sign * (plant.open + rnd() * 0.35), size, width * plant.thin, depth - 1, -sign * plant.curl)
  }
}

const THREAD = { pairs: [8, 10, 7], reach: [0.34, 0.5, 0.62], open: 0.42, thin: 0.56, curl: 1.5 }

/** A thin blade with a midrib, veins and a ruffled edge. Light passes through it; where blades cross, less does. */
function blade(ctx, rnd, x, y, angle, length, width, bend) {
  const steps = 60
  const wave = rnd() * 9
  const rib = []
  for (let i = 0; i <= steps; i++) {
    const at = i / steps
    const half = (width / 2) * Math.sin(Math.PI * at ** 0.8) ** 0.85
    const ruffle = (sign) => half * (1 + 0.13 * Math.sin(at * 19 + wave * sign) + 0.06 * Math.sin(at * 43 + wave))
    rib.push({ x, y, angle, left: ruffle(1), right: ruffle(-1) })
    x += (Math.cos(angle) * length) / steps
    y += (Math.sin(angle) * length) / steps
    angle += bend / steps
  }
  const edge = (p, sign, share = 1) => {
    const w = (sign > 0 ? p.left : p.right) * share
    return [p.x - Math.sin(p.angle) * w * sign, p.y + Math.cos(p.angle) * w * sign]
  }
  const outline = [...rib.map((p) => edge(p, 1)), ...rib.map((p) => edge(p, -1)).reverse()]
  ctx.beginPath()
  for (const point of outline) ctx.lineTo(...point)
  ctx.closePath()
  ctx.fillStyle = 'rgb(255 255 255 / 0.4)'
  ctx.fill()
  ctx.strokeStyle = 'rgb(255 255 255 / 0.3)'
  ctx.lineWidth = width * 0.022
  ctx.stroke()
  // Veins: leave the midrib at a slant and fade towards the edge.
  ctx.lineCap = 'round'
  for (let i = 4; i < steps - 5; i += 3) {
    for (const sign of [1, -1]) {
      const from = rib[i]
      const to = edge(rib[Math.min(steps, i + 7)], sign, 0.86)
      const mid = edge(rib[Math.min(steps, i + 3)], sign, 0.5)
      ctx.strokeStyle = 'rgb(255 255 255 / 0.26)'
      ctx.lineWidth = width * 0.02
      ctx.beginPath()
      ctx.moveTo(from.x, from.y)
      ctx.quadraticCurveTo(...mid, ...to)
      ctx.stroke()
    }
  }
  const tail = rib[0]
  strand(ctx, tail.x, tail.y, tail.angle, length * 0.97, width * 0.085, bend, 0.9)
  return rib
}

/** A leafy red weed: a stem, blades along it in turn, small blades growing out of the large ones. */
function leafy(ctx, rnd, x, y, angle, length, width, bend, count) {
  const stem = strand(ctx, x, y, angle, length, width, bend, 0.95)
  for (let i = 0; i < count; i++) {
    const at = 0.14 + (0.84 * i) / (count - 1)
    const [px, py, a] = stem[Math.min(stem.length - 1, Math.round(at * (stem.length - 1)))]
    const sign = i % 2 ? 1 : -1
    const last = i === count - 1
    const size = length * (last ? 0.44 : 0.33 + 0.3 * Math.sin(Math.PI * (0.2 + at * 0.62))) * (0.88 + rnd() * 0.24)
    const lean = last ? 0.1 : sign * (1.28 - 0.5 * at + rnd() * 0.18)
    const rib = blade(ctx, rnd, px, py, a + lean, size, size * (0.2 + rnd() * 0.05), -sign * (0.55 + rnd() * 0.6))
    for (const [spot, side] of [[0.18, 1], [0.3, -1]]) {
      if (rnd() < 0.35) continue
      const from = rib[Math.round(rib.length * spot)]
      const young = size * (0.26 + rnd() * 0.16)
      blade(ctx, rnd, from.x, from.y, from.angle + side * (0.7 + rnd() * 0.3), young, young * 0.3, -side * 0.5)
    }
  }
}

/** size: the side of the square master in pixels. All places are fractions of it. */
export function drawWeed(ctx, size) {
  const thread = (seed, x, y, angle, length, width, turn) => {
    grow(ctx, randomFrom(seed), THREAD, x * size, y * size, (angle * Math.PI) / 180, length * size, width * size, 3, turn)
  }
  // Fine threads: some behind the specimen, some for the parts of the sheet that only one shape shows.
  thread(41, 0.055, 0.7, -66, 0.33, 0.0046, 0.8)
  thread(59, 0.955, 0.3, 112, 0.33, 0.0046, 0.8)
  thread(61, 0.7, 0.035, 158, 0.27, 0.0046, -0.8)
  thread(83, 0.3, 0.965, -20, 0.3, 0.0046, -0.8)
  // The specimen, inside the safe area.
  leafy(ctx, randomFrom(29), 0.47 * size, 0.775 * size, -1.78, 0.42 * size, 0.0085 * size, 0.5, 9)
  // The holdfast, and sand that came with it.
  const rnd = randomFrom(5)
  ctx.fillStyle = 'rgb(255 255 255 / 0.8)'
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2
    const r = rnd() ** 2 * 0.018
    ctx.beginPath()
    ctx.ellipse((0.47 + Math.cos(a) * r) * size, (0.778 + Math.sin(a) * r * 0.7) * size, (0.001 + rnd() * 0.004) * size, (0.001 + rnd() * 0.003) * size, a, 0, 7)
    ctx.fill()
  }
  for (let i = 0; i < 150; i++) {
    ctx.beginPath()
    ctx.arc(rnd() * size, rnd() * size, (0.0004 + rnd() ** 3 * 0.0016) * size, 0, 7)
    ctx.fill()
  }
}
